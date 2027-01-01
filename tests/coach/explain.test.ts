// What is sent to the model and what is made of its answer. No model is needed:
// a stand-in answers in its place.
import { describe, expect, it } from 'vitest'
import { explain, MAX_EXPLAINED, questionFor, type Context } from '../../src/coach/explain.ts'
import { askModel, gemma, type ModelProvider } from '../../src/coach/model.ts'
import type { Finding } from '../../src/engine/coach.ts'

const context: Context = {
  challenge: { title: 'Ask', brief: 'Answer /ask.' },
  notes: ['The model is scripted.'],
  nodes: [
    { id: 'users', label: 'Users', code: null },
    { id: 'gateway', label: 'API gateway', code: 'forward everything' },
    { id: 'app', label: 'App server', code: 'say hello' },
  ],
  edges: [{ from: 'users', to: 'gateway' }],
  components: ['API gateway', 'App server', 'Cache'],
  language: 'JavaScript',
}

const finding = (title: string, nodes: string[] = []): Finding => ({
  level: 'problem',
  title,
  detail: 'Facts.',
  lead: 'This way.',
  nodes,
})

/** Answers as the API does, and keeps what it was sent. */
function standIn(content: unknown, status = 200) {
  interface Body {
    messages: { content: string }[]
  }
  const sent: { url: string; headers: Record<string, string>; body: Body }[] = []
  const send = async (url: unknown, init?: RequestInit) => {
    sent.push({
      url: String(url),
      headers: init!.headers as Record<string, string>,
      body: JSON.parse(init!.body as string),
    })
    const text = typeof content === 'string' ? content : JSON.stringify(content)
    return new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), { status })
  }
  return { send: send as typeof fetch, sent }
}

const signal = new AbortController().signal
const ask = (send: typeof fetch, to: ModelProvider = gemma) =>
  askModel(to, { system: 'S', user: 'U', schema: {} }, signal, send)

describe('the question', () => {
  it('gives the facts, numbered, and the arrows and code behind them', () => {
    const { system, user } = questionFor(context, [finding('App is full', ['app'])])

    expect(system).toContain('never add others')
    expect(user).toContain('users -> gateway')
    expect(user).toContain('- The model is scripted.')
    expect(user).toContain('1. App is full. Facts. This way.')
    expect(user).toContain('Components the simulator has: API gateway, App server, Cache.')
    // The component a finding names comes first.
    expect(user.indexOf('Code of app')).toBeLessThan(user.indexOf('Code of gateway'))
  })

  it('stays short however long the code is', () => {
    const long = { ...context, nodes: context.nodes.map((n) => ({ ...n, code: 'x'.repeat(9000) })) }

    expect(questionFor(long, [finding('One')]).user.length).toBeLessThan(6500)
  })
})

describe('asking', () => {
  it('sends the provider’s address, model and settings', async () => {
    const { send, sent } = standIn({ ok: true })

    expect(await ask(send)).toEqual({ ok: true })
    expect(sent[0]!.url).toBe('http://localhost:11434/v1/chat/completions')
    expect(sent[0]!.headers).not.toHaveProperty('authorization')
    expect(sent[0]!.body).toMatchObject({
      model: 'gemma4:12b',
      reasoning_effort: 'none',
      response_format: { type: 'json_schema' },
    })
  })

  it('goes elsewhere, with a key, by changing the provider alone', async () => {
    const { send, sent } = standIn({ ok: true })
    const other = { ...gemma, url: 'https://example.test/v1', model: 'm', extra: {} }

    await ask(send, { ...other, apiKey: () => 'test-key' })

    expect(sent[0]!.url).toBe('https://example.test/v1/chat/completions')
    expect(sent[0]!.headers.authorization).toBe('Bearer test-key')
    expect(sent[0]!.body).not.toHaveProperty('reasoning_effort')
  })

  it('says what to do when it isn’t running, or lacks the model', async () => {
    const down = (async () => {
      throw new TypeError('fetch failed')
    }) as typeof fetch

    await expect(ask(down)).rejects.toThrow('ollama serve')
    await expect(ask(standIn({}, 404).send)).rejects.toThrow('ollama pull gemma4:12b')
    await expect(ask(standIn({}, 500).send)).rejects.toThrow('error 500')
    await expect(ask(standIn('not json').send)).rejects.toThrow('couldn’t be read')
  })
})

describe('explaining', () => {
  const findings = [finding('One'), finding('Two')]

  it('matches each answer to its finding, whatever the order', async () => {
    const { send } = standIn({
      explanations: [
        { finding: 2, why: 'w2', hint: 'call `send`' },
        { finding: 9, why: 'made up', hint: 'made up' },
        { finding: 1, why: 'w1', hint: 'h1' },
      ],
    })

    expect(await explain(gemma, context, findings, signal, send)).toEqual([
      { why: 'w1', hint: 'h1' },
      { why: 'w2', hint: 'call send' },
    ])
  })

  it('asks about the first few only', async () => {
    const many = Array.from({ length: MAX_EXPLAINED + 2 }, (_, i) => finding(`Number ${i + 1}`))
    const { send, sent } = standIn({ explanations: [{ finding: 1, why: 'w', hint: 'h' }] })

    const result = await explain(gemma, context, many, signal, send)

    expect(result).toHaveLength(many.length)
    expect(sent[0]!.body.messages[1]!.content).not.toContain(`Number ${MAX_EXPLAINED + 1}`)
  })

  it('fails when the answer has nothing usable in it', async () => {
    const { send } = standIn({ nonsense: true })

    await expect(explain(gemma, context, findings, signal, send)).rejects.toThrow('couldn’t be read')
  })
})
