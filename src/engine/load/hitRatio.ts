// How often a lookup finds its key, from the traffic, the number of keys, their
// popularity, the TTL and the room in the cache. This is the steady state: a
// cache that has had time to fill.

export interface KeyTraffic {
  id: string
  lookupsPerSecond: number
  keys: number
  /** Zipf exponent: how much more popular the popular keys are. */
  skew: number
  /** Null if items never expire. */
  ttlSeconds: number | null
  /** How long ago the store was emptied, if it has had no time to fill. */
  warmSeconds?: number
  /** What your own eviction code keeps, next to least recently used. 1 if left out. */
  efficiency?: number
}

/** Keys of similar popularity, handled together to keep this quick. */
interface Bucket {
  count: number
  /** Share of lookups that go to each key in the bucket. */
  share: number
}

const cache = new Map<string, Bucket[]>()

function buckets(keys: number, skew: number): Bucket[] {
  const name = `${keys}:${skew}`
  const known = cache.get(name)
  if (known) return known

  const result: Bucket[] = []
  let total = 0
  for (let first = 1; first <= keys; ) {
    // One key each at the top, then buckets a fifth wider each time.
    const last = Math.min(keys, Math.max(first, Math.floor(first * 1.2)))
    let sum = 0
    for (let rank = first; rank <= last; rank++) sum += rank ** -skew
    total += sum
    result.push({ count: last - first + 1, share: sum / (last - first + 1) })
    first = last + 1
  }
  for (const bucket of result) bucket.share /= total
  cache.set(name, result)
  return result
}

/**
 * Che's approximation for a full cache that drops the least recently used item:
 * an item stays for about the same time T, whichever it is.
 */
function timeInCache(groups: { traffic: KeyTraffic; keys: Bucket[] }[], capacity: number) {
  const held = (time: number) => {
    let items = 0
    for (const { traffic, keys } of groups) {
      for (const { count, share } of keys) {
        items += count * (1 - Math.exp(-traffic.lookupsPerSecond * share * time))
      }
    }
    return items
  }

  // Search on a log scale between a microsecond and about thirty years.
  let low = -6
  let high = 9
  for (let step = 0; step < 40; step++) {
    const middle = (low + high) / 2
    if (held(10 ** middle) > capacity) high = middle
    else low = middle
  }
  return 10 ** low
}

/** The hit ratio of each group, for groups that share one cache. */
export function hitRatios(groups: KeyTraffic[], capacity: number): Map<string, number> {
  const used = groups.map((traffic) => ({ traffic, keys: buckets(traffic.keys, traffic.skew) }))
  const wanted = used.reduce(
    (sum, { traffic }) => sum + (traffic.lookupsPerSecond > 0 ? traffic.keys : 0),
    0,
  )
  const time = capacity <= 0 ? 0 : wanted > capacity ? timeInCache(used, capacity) : Infinity

  return new Map(
    used.map(({ traffic, keys }) => {
      const { id, lookupsPerSecond, ttlSeconds, warmSeconds, efficiency = 1 } = traffic
      let ratio = 0
      for (const { count, share } of keys) {
        const rate = lookupsPerSecond * share
        if (rate <= 0 || time <= 0) continue
        const kept = time === Infinity ? 1 : 1 - Math.exp(-rate * time)
        const stillThere = Math.min(1, kept * efficiency)
        const stillFresh =
          ttlSeconds === null ? 1 : (rate * ttlSeconds) / (1 + rate * ttlSeconds)
        // Since being emptied, a key is only there if it has been asked for.
        const alreadyAsked =
          warmSeconds === undefined ? 1 : 1 - Math.exp(-rate * warmSeconds)
        ratio += count * share * Math.min(stillThere, stillFresh, alreadyAsked)
      }
      return [id, Math.min(1, ratio)]
    }),
  )
}
