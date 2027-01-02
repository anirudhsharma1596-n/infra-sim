// The components that need no code. Each answers from the scenario's data.
import { assumed } from '../../catalog/facts/aws.ts'
import { components } from '../../catalog/index.ts'
import { isDatabase, type ComponentType } from '../../catalog/types.ts'
import { hash } from '../hash.ts'
import { same } from './same.ts'
import { chatAnswer } from './chat.ts'
import { pickTools } from './pickTool.ts'
import type { NodeOptions, ScenarioData, SimResponse } from './types.ts'

export type BuiltIn = (message: unknown, now: number) => SimResponse

interface Message {
  op?: unknown
  key?: unknown
  value?: unknown
  ttlSeconds?: unknown
  history?: unknown
  messages?: unknown
  tools?: unknown
  round?: unknown
  text?: unknown
  to?: unknown
  vector?: unknown
  k?: unknown
  id?: unknown
  onlyIf?: unknown
  field?: unknown
  amount?: unknown
  min?: unknown
  item?: unknown
}

const ok = (body: unknown = null): SimResponse => ({ status: 200, body })
const missing: SimResponse = { status: 404, body: null }

function usage(type: ComponentType): SimResponse {
  const { label, messages = [] } = components[type]
  return { status: 400, body: `${label} understands ${messages.join(' or ')}` }
}

const conflict: SimResponse = { status: 409, body: null }
const badCondition: SimResponse = {
  status: 400,
  body: "onlyIf is 'missing', or an object with the fields that must still be the same",
}
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** A keyed store: the database, object storage and the cache. */
function store(type: ComponentType, contents: Record<string, unknown>): BuiltIn {
  const items = new Map<string, { value: unknown; expiresAt: number }>(
    Object.entries(contents).map(([key, value]) => [key, { value, expiresAt: Infinity }]),
  )
  const writes = type === 'cache' ? 'set' : 'put'

  return (message, now) => {
    const { op, key, value, ttlSeconds, onlyIf } = (message ?? {}) as Message
    if (typeof key !== 'string') return usage(type)
    const stored = items.get(key)
    const held = stored && stored.expiresAt > now ? stored : undefined

    if (op === 'get') return held ? ok(held.value) : missing
    if (op === 'delete') {
      items.delete(key)
      return ok()
    }
    if (op === 'add') {
      const { field, amount, min } = message as Message
      if (typeof field !== 'string' || typeof amount !== 'number') return usage(type)
      if (!held) return missing
      const record = held.value
      const was = isRecord(record) ? record[field] : undefined
      if (!isRecord(record) || typeof was !== 'number') {
        return { status: 400, body: `There is no number called ${field} under ${key}` }
      }
      if (typeof min === 'number' && was + amount < min) return conflict
      const changed = { ...record, [field]: was + amount }
      items.set(key, { value: changed, expiresAt: held.expiresAt })
      return ok(changed)
    }
    if (op === 'addItem' || op === 'removeItem') {
      const { item } = message as Message
      if (item === undefined) return usage(type)
      const was = held ? held.value : []
      if (!Array.isArray(was)) return { status: 400, body: `What is under ${key} isn't a list` }
      // One step, so two at the same moment both count.
      const list =
        op === 'addItem' ? [...was, item] : was.filter((other) => !same(other, item))
      items.set(key, { value: list, expiresAt: held?.expiresAt ?? Infinity })
      return ok(list)
    }
    if (op === writes) {
      // Checked and written in one step, so nothing can get in between.
      if (onlyIf !== undefined) {
        if (onlyIf !== 'missing' && !isRecord(onlyIf)) return badCondition
        const unchanged =
          onlyIf === 'missing'
            ? !held
            : held !== undefined &&
              Object.entries(onlyIf).every(([field, was]) =>
                same((held.value as Record<string, unknown> | null)?.[field], was),
              )
        if (!unchanged) return conflict
      }
      const expiresAt = typeof ttlSeconds === 'number' ? now + ttlSeconds * 1000 : Infinity
      items.set(key, { value: value ?? null, expiresAt })
      return ok()
    }
    return usage(type)
  }
}

/** Takes any message. Who gets it is worked out by the run. */
const accepts =
  (type: ComponentType): BuiltIn =>
  (message) =>
    message === undefined || message === null ? usage(type) : { status: 202, body: null }

/** Sends the email or the text, to whoever it is for. */
const emailAndSms: BuiltIn = (message) => {
  const { op, to } = (message ?? {}) as Message
  return (op === 'email' || op === 'sms') && typeof to === 'string'
    ? ok({ sent: true })
    : usage('email-sms')
}

/** What the vector database holds before anything is put in it. */
const PASSAGES = [
  'Orders leave our warehouse within two working days.',
  'A refund reaches your card in five to ten days.',
  'You can change an order until it is packed.',
  'Standard delivery takes three to five working days.',
  'Returns are free within thirty days.',
  'We send a tracking link once a parcel is on its way.',
].map((text, i) => [`passage${i + 1}`, text] as const)

const MAX_MATCHES = 10

/** About how many tokens these messages are, going by the length of what they say. */
export function tokensOf(messages: unknown[]): number {
  const characters = messages.reduce<number>((total, message) => {
    const { content } = (message ?? {}) as { content?: unknown }
    if (content === undefined) return total
    return total + (typeof content === 'string' ? content : JSON.stringify(content)).length
  }, 0)
  return Math.ceil(characters / assumed.charsPerToken.value)
}

/**
 * A model that follows a script: no real model is ever asked. Tools with a
 * description are picked by the words the question shares with them; without
 * one, they are asked for in turn, as many times as the setting says.
 */
function languageModel(data: ScenarioData, options: NodeOptions): BuiltIn {
  const { toolCalls = 1, rejects = 1, tools: known } = options
  return (message) => {
    const { op, history, messages, tools, round } = (message ?? {}) as Message
    if (op === 'recommend' && Array.isArray(history)) return ok(data.recommendations)
    // As a check it can't really judge: it says no to the first tries, then yes.
    if (op === 'judge') {
      const tried = typeof round === 'number' ? round : 1
      if (tried > rejects) return ok({ pass: true })
      return ok({ pass: false, because: `Not good enough yet (scripted: no ${tried} of ${rejects})` })
    }
    if (op !== 'chat' || !Array.isArray(messages)) return usage('ai-model')

    const said = messages as { role?: unknown; content?: unknown }[]
    // It says which tools it couldn't use, as a real one would be likely to.
    const missed = said.flatMap((item) => {
      const failed = (item?.content as { failed?: unknown } | null)?.failed
      return item?.role === 'tool' && typeof failed === 'string' ? [failed] : []
    })
    const sorry = missed.length ? `I couldn’t use ${[...new Set(missed)].join(' or ')}. ` : ''
    const answer = { answer: sorry + chatAnswer(said) }
    const offered = Array.isArray(tools)
      ? tools.filter((item): item is string => typeof item === 'string')
      : []
    if (offered.length === 0 || toolCalls === 0) return ok(answer)

    const asking = said.findLastIndex((item) => item?.role === 'user')
    const question = said[asking]?.content
    const input = question ?? null
    const results = (of: typeof said) => of.filter((item) => item?.role === 'tool').length

    if (!offered.some((id) => known?.[id]?.description)) {
      const done = results(said)
      return ok(done >= toolCalls ? answer : { tool: offered[done % offered.length], input })
    }

    const text = typeof question === 'string' ? question : JSON.stringify(input)
    const picks = pickTools(
      text,
      [...new Set(offered)].map((id) => ({ id, ...known?.[id] })),
    )
    const pick = picks[results(said.slice(asking + 1))]
    if (pick) return ok({ tool: pick.id, input, matched: pick.words })
    // When no tool matches at all, say so: a tool the learner expected wasn't used.
    return ok(picks.length ? answer : { ...answer, matched: [] })
  }
}

/** Made-up numbers that depend only on the text, so the same text matches itself. */
function embeddingModel({ dimensions = 1024 }: NodeOptions): BuiltIn {
  return (message) => {
    const { op, text } = (message ?? {}) as Message
    if (op !== 'embed' || typeof text !== 'string') return usage('embedding-model')
    const vector = [0, 1, 2, 3].map((i) => (hash(`${i}:${text}`) % 2000) / 1000 - 1)
    return ok({ vector, dimensions })
  }
}

function vectorDatabase(): BuiltIn {
  const passages = new Map<string, string>(PASSAGES)

  return (message) => {
    const { op, vector, k, id, text } = (message ?? {}) as Message
    if (op === 'upsert' && typeof id === 'string' && typeof text === 'string') {
      passages.set(id, text)
      return ok()
    }
    if (op !== 'search' || !Array.isArray(vector)) return usage('vector-db')

    const wanted = typeof k === 'number' ? Math.max(0, Math.min(MAX_MATCHES, k)) : 3
    const query = JSON.stringify(vector)
    const matches = [...passages]
      .map(([id, text]) => ({ id, text, score: (hash(`${query}:${id}`) % 1000) / 1000 }))
      .sort((a, b) => b.score - a.score)
      .slice(0, wanted)
    return ok({ matches })
  }
}

export function createBuiltIn(
  type: ComponentType,
  data: ScenarioData,
  options: NodeOptions = {},
): BuiltIn {
  if (isDatabase(type)) return store(type, data.database)
  if (type === 'object-storage') return store(type, data.storage)
  if (type === 'cache') return store(type, {})
  if (type === 'queue' || type === 'notifications') return accepts(type)
  if (type === 'email-sms') return emailAndSms
  if (type === 'embedding-model') return embeddingModel(options)
  if (type === 'vector-db') return vectorDatabase()
  return languageModel(data, options)
}
