import type { Call } from './types.ts'

/** "users → gateway → app → [cache get (miss), db get]" */
export function describePath(call: Call): string {
  const notes: string[] = []
  if (call.type === 'cache' && call.op === 'get') notes.push(call.status === 200 ? 'hit' : 'miss')
  else if (call.type !== 'users' && call.status >= 400) notes.push(String(call.status))
  if (call.memory.some((lookup) => lookup.hit)) notes.push('memory hit')

  const name = call.op ? `${call.component} ${call.op}` : call.component
  const self = notes.length ? `${name} (${notes.join(', ')})` : name

  const next = call.calls.map(describePath)
  if (next.length === 0) return self
  return `${self} → ${next.length === 1 ? next[0] : `[${next.join(', ')}]`}`
}
