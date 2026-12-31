// The components that need no code. Each answers from the scenario's data.
import { components } from '../../catalog/index.ts'
import type { ComponentType } from '../../catalog/types.ts'
import type { ScenarioData, SimResponse } from './types.ts'

export type BuiltIn = (message: unknown, now: number) => SimResponse

interface Message {
  op?: unknown
  key?: unknown
  value?: unknown
  ttlSeconds?: unknown
  history?: unknown
}

const ok = (body: unknown = null): SimResponse => ({ status: 200, body })
const missing: SimResponse = { status: 404, body: null }

function usage(type: ComponentType): SimResponse {
  const { label, messages = [] } = components[type]
  return { status: 400, body: `${label} understands ${messages.join(' or ')}` }
}

/** A keyed store: the database, object storage and the cache. */
function store(type: ComponentType, contents: Record<string, unknown>): BuiltIn {
  const items = new Map<string, { value: unknown; expiresAt: number }>(
    Object.entries(contents).map(([key, value]) => [key, { value, expiresAt: Infinity }]),
  )
  const writes = type === 'cache' ? 'set' : 'put'

  return (message, now) => {
    const { op, key, value, ttlSeconds } = (message ?? {}) as Message
    if (typeof key !== 'string') return usage(type)

    if (op === 'get') {
      const item = items.get(key)
      return item && item.expiresAt > now ? ok(item.value) : missing
    }
    if (op === writes) {
      const expiresAt = typeof ttlSeconds === 'number' ? now + ttlSeconds * 1000 : Infinity
      items.set(key, { value: value ?? null, expiresAt })
      return ok()
    }
    return usage(type)
  }
}

export function createBuiltIn(type: ComponentType, data: ScenarioData): BuiltIn {
  if (type === 'database') return store(type, data.database)
  if (type === 'object-storage') return store(type, data.storage)
  if (type === 'cache') return store(type, {})

  return (message) => {
    const { op, history } = (message ?? {}) as Message
    return op === 'recommend' && Array.isArray(history) ? ok(data.recommendations) : usage(type)
  }
}
