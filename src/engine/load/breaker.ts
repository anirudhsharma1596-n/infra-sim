// What a circuit breaker does, a second at a time.

export interface BreakerRule {
  /** The share of calls that must fail, in one second, to open it. */
  failShare: number
  /** Seconds it stays open before trying again. */
  openS: number
  /** Calls it lets through in a second to see whether things work again. */
  probes: number
}

/**
 * Closed lets everything through and open lets nothing through. Half-open tries
 * a few.
 */
export type Phase = 'closed' | 'open' | 'half-open'

export interface BreakerState {
  phase: Phase
  /** The first second it spent like this. */
  since: number
}

export const initialBreaker: BreakerState = { phase: 'closed', since: 0 }

/** Where it is as a second starts: open for long enough, it is ready to try. */
export function atSecond(
  { openS }: BreakerRule,
  state: BreakerState,
  second: number,
): BreakerState {
  if (state.phase !== 'open' || second - state.since < openS) return state
  return { phase: 'half-open', since: second }
}

/** How many of this second's calls it lets through. */
export function lets({ probes }: BreakerRule, { phase }: BreakerState, calls: number): number {
  if (phase === 'closed') return calls
  return phase === 'open' ? 0 : Math.min(calls, probes)
}

/** Where it is after a second, going by the calls it let through. */
export function afterSecond(
  { failShare }: BreakerRule,
  state: BreakerState,
  { passed, failed }: { passed: number; failed: number },
  second: number,
): BreakerState {
  // With nothing let through, there is nothing to go by.
  if (state.phase === 'open' || passed <= 0) return state
  // A hair under, so that sums of shares don't miss a threshold they meet.
  if (failed / passed >= failShare - 1e-9) return { phase: 'open', since: second + 1 }
  return state.phase === 'closed' ? state : { phase: 'closed', since: second + 1 }
}
