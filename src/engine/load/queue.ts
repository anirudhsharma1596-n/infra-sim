// Textbook queueing. Times are in seconds and rates are per second.

/** The share of load at which the queue formula stops growing. */
const MAX_LOAD = 0.99

/**
 * The chance that an arrival has to wait in an M/M/c queue, where `offered` is
 * arrival rate × service time. Uses the Erlang B recursion, which stays stable.
 */
export function erlangC(servers: number, offered: number): number {
  let blocking = 1
  for (let n = 1; n <= servers; n++) blocking = (offered * blocking) / (n + offered * blocking)
  const load = offered / servers
  return blocking / (1 - load * (1 - blocking))
}

/** The chance of waiting, and how long those who wait do so on average. */
export function waiting(servers: number, arrivals: number, serviceSeconds: number) {
  const capacity = servers / serviceSeconds
  const rate = Math.min(arrivals, capacity * MAX_LOAD)
  return {
    chance: rate > 0 ? erlangC(servers, rate * serviceSeconds) : 0,
    seconds: 1 / (capacity - rate),
  }
}

export function meanWaitSeconds(servers: number, arrivals: number, serviceSeconds: number): number {
  const { chance, seconds } = waiting(servers, arrivals, serviceSeconds)
  return chance * seconds
}

/** One second of the backlog: what is left over, and what didn't fit. */
export function stepQueue(backlog: number, arrivals: number, capacity: number, queueMax: number) {
  const left = Math.max(0, backlog + arrivals - capacity)
  return { backlog: Math.min(left, queueMax), rejected: Math.max(0, left - queueMax) }
}
