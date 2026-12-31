/** A mistake in the design or the code that we can explain in our own words. */
export class SimError extends Error {}

export function describeError(thrown: unknown): string {
  if (thrown instanceof SimError) return thrown.message
  if (thrown instanceof Error) return `${thrown.name}: ${thrown.message}`
  return String(thrown)
}

/** Messages cross the network as data, so they are copied, never shared. */
export function plain(value: unknown, what: string): unknown {
  if (value === undefined) return null
  try {
    return JSON.parse(JSON.stringify(value)) as unknown
  } catch {
    throw new SimError(`${what} must be plain data, such as objects, lists, text and numbers.`)
  }
}
