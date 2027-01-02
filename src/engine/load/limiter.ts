// What a rate limiter lets through, a second at a time.

export interface LimiterRule {
  algorithm: 'fixed-window' | 'sliding-window' | 'token-bucket' | 'leaky-bucket'
  /** Requests a second it allows, over time. */
  rps: number
  /** The length of the window, for the two that count in windows. */
  windowS: number
  /** For the two buckets: tokens it can save up, or requests it can keep waiting. */
  burst: number
}

/** What is carried from one second to the next. */
export interface LimiterState {
  /** Let through in each of the last seconds of the window. */
  recent: number[]
  tokens: number
  /** Requests waiting in line. Only the leaky bucket keeps any. */
  waiting: number
}

export interface LimiterStep {
  /** Sent on to what is behind, which for a leaky bucket may have arrived earlier. */
  passed: number
  rejected: number
  state: LimiterState
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)

export function initialLimiter({ algorithm, burst }: LimiterRule): LimiterState {
  return { recent: [], tokens: algorithm === 'token-bucket' ? burst : 0, waiting: 0 }
}

export function stepLimiter(
  { algorithm, rps, windowS, burst }: LimiterRule,
  state: LimiterState,
  arrivals: number,
  second: number,
): LimiterStep {
  const done = (passed: number, changes: Partial<LimiterState> = {}): LimiterStep => ({
    passed,
    rejected: Math.max(0, arrivals - passed),
    state: { ...state, ...changes },
  })

  if (algorithm === 'fixed-window' || algorithm === 'sliding-window') {
    // A fixed window starts afresh every so often. A sliding one is always the
    // last so many seconds.
    const kept =
      algorithm === 'fixed-window' && second % windowS === 0 ? [] : state.recent
    const passed = Math.min(arrivals, Math.max(0, rps * windowS - sum(kept)))
    const recent = [...kept, passed]
    return done(passed, {
      // With this second's added, a sliding window keeps what the next one counts.
      recent:
        algorithm === 'sliding-window'
          ? recent.slice(Math.max(0, recent.length - (windowS - 1)))
          : recent,
    })
  }

  if (algorithm === 'token-bucket') {
    // Tokens come in all through the second, so those count too.
    const passed = Math.min(arrivals, state.tokens + rps)
    return done(passed, { tokens: Math.min(burst, state.tokens + rps - passed) })
  }

  const all = state.waiting + arrivals
  const passed = Math.min(all, rps)
  const waiting = Math.min(all - passed, burst)
  return { passed, rejected: all - passed - waiting, state: { ...state, waiting } }
}
