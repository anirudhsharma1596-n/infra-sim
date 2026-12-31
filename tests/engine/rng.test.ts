import { describe, expect, it } from 'vitest'
import { createRng } from '../../src/engine/rng.ts'

const take = (seed: number, count: number) => {
  const rng = createRng(seed)
  return Array.from({ length: count }, rng)
}

describe('createRng', () => {
  it('gives the same sequence for the same seed', () => {
    expect(take(42, 100)).toEqual(take(42, 100))
  })

  it('gives a different sequence for a different seed', () => {
    expect(take(1, 100)).not.toEqual(take(2, 100))
  })

  it('stays in [0, 1) and is roughly uniform', () => {
    const values = take(7, 100_000)
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0)
    expect(Math.max(...values)).toBeLessThan(1)

    const buckets = new Array<number>(10).fill(0)
    for (const value of values) buckets[Math.floor(value * 10)]! += 1
    for (const count of buckets) {
      expect(count).toBeGreaterThan(9_500)
      expect(count).toBeLessThan(10_500)
    }
  })
})
