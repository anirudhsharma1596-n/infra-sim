/** The most of a move's data that is kept, so a big answer doesn't fill the screen. */
export const MAX_DATA = 2000

/** What crossed between two components, as JSON text. */
export function textOf(value: unknown): string {
  const text = JSON.stringify(value) ?? ''
  return text.length > MAX_DATA ? `${text.slice(0, MAX_DATA)}…` : text
}
