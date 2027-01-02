import type { Call, RequestRun } from './types.ts'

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

/** "5 answered 201, 15 answered 409", for requests sent together. */
export function describeAnswers(runs: RequestRun[]): string {
  const counts = new Map<number | undefined, number>()
  for (const { response } of runs) {
    counts.set(response?.status, (counts.get(response?.status) ?? 0) + 1)
  }
  return [...counts]
    .sort(([a = 0], [b = 0]) => a - b)
    .map(([status, count]) => `${count} ${status ? `answered ${status}` : 'got no answer'}`)
    .join(', ')
}
