import { describe, expect, it } from 'vitest'
import { hitRatios, type KeyTraffic } from '../../src/engine/load/hitRatio.ts'

const traffic = (changes: Partial<KeyTraffic> = {}): KeyTraffic => ({
  id: 'a',
  lookupsPerSecond: 100,
  keys: 1,
  skew: 0.8,
  ttlSeconds: null,
  ...changes,
})
const ratio = (item: KeyTraffic, capacity = 1_000_000) => hitRatios([item], capacity).get(item.id)!

describe('hit ratios', () => {
  it('for one key with a TTL is rT / (1 + rT)', () => {
    expect(ratio(traffic({ lookupsPerSecond: 2, ttlSeconds: 5 }))).toBeCloseTo(10 / 11, 6)
  })

  it('is total when everything fits and nothing expires', () => {
    expect(ratio(traffic({ keys: 500 }), 500)).toBe(1)
  })

  it('is nothing without traffic or without room', () => {
    expect(ratio(traffic({ lookupsPerSecond: 0 }))).toBe(0)
    expect(ratio(traffic({ keys: 10 }), 0)).toBe(0)
  })

  it('rises with capacity, and popular keys make a small cache worth having', () => {
    const small = ratio(traffic({ keys: 10_000 }), 1000)
    const large = ratio(traffic({ keys: 10_000 }), 5000)
    expect(small).toBeGreaterThan(0.1) // better than the 10% of keys it can hold
    expect(large).toBeGreaterThan(small)
    expect(large).toBeLessThan(1)
  })

  it('rises with a longer TTL', () => {
    const short = ratio(traffic({ keys: 1000, ttlSeconds: 1 }))
    const long = ratio(traffic({ keys: 1000, ttlSeconds: 600 }))
    expect(long).toBeGreaterThan(short)
  })

  it('shares one cache between the keys that use it', () => {
    const alone = ratio(traffic({ keys: 5000 }), 1000)
    const shared = hitRatios(
      [traffic({ keys: 5000 }), traffic({ id: 'b', keys: 5000 })],
      1000,
    ).get('a')!
    expect(shared).toBeLessThan(alone)
  })
})
