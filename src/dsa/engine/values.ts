// Reading what is typed into a block, and writing values out as text.

/** As much of one value as is shown. */
const LONGEST = 60

/** A number if it looks like one, otherwise the text without its quotes. */
export function parseValue(text: string): number | string {
  const bare = text.trim().replace(/^["']|["']$/g, '')
  return bare !== '' && !Number.isNaN(Number(bare)) ? Number(bare) : bare
}

export const parseValues = (text: string) =>
  text
    .split(',')
    .filter((part) => part.trim())
    .map(parseValue)

/** "A-B, A-C" as who is next to whom, both ways. */
export function parseEdges(text: string) {
  const next = new Map<number | string, (number | string)[]>()
  const join = (a: number | string, b: number | string) => {
    const others = next.get(a)
    if (others) others.push(b)
    else next.set(a, [b])
  }
  for (const pair of text.split(',')) {
    const [a, b] = pair.split('-').map((end) => end.trim())
    if (!a || !b) continue
    join(parseValue(a), parseValue(b))
    join(parseValue(b), parseValue(a))
  }
  return next
}

function written(value: unknown, depth: number): string {
  if (typeof value === 'string') return depth === 0 ? value : `"${value}"`
  if (typeof value === 'function') return 'function'
  if (value === null || typeof value !== 'object') return String(value)
  if (depth > 2) return '…'
  const inner = (item: unknown) => written(item, depth + 1)
  if (Array.isArray(value)) return `[${value.slice(0, 20).map(inner).join(', ')}]`
  if (value instanceof Set) return `{${[...value].slice(0, 20).map(inner).join(', ')}}`
  const entries = value instanceof Map ? [...value] : Object.entries(value)
  return `{${entries
    .slice(0, 20)
    .map(([key, item]) => `${String(key)}: ${inner(item)}`)
    .join(', ')}}`
}

/** A value as the canvas shows it: short, and text without quotes. */
export function show(value: unknown): string {
  let text: string
  try {
    text = written(value, 0)
  } catch {
    text = '…'
  }
  return text.length > LONGEST ? `${text.slice(0, LONGEST - 1)}…` : text
}
