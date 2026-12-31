import { describe, expect, it } from 'vitest'
import { erlangC, meanWaitSeconds, stepQueue } from '../../src/engine/load/queue.ts'

describe('Erlang C, the chance of having to wait', () => {
  it('equals the utilisation for one server (M/M/1)', () => {
    expect(erlangC(1, 0.3)).toBeCloseTo(0.3, 10)
    expect(erlangC(1, 0.9)).toBeCloseTo(0.9, 10)
  })

  it('matches known M/M/c values', () => {
    expect(erlangC(2, 1)).toBeCloseTo(1 / 3, 10)
    expect(erlangC(10, 8)).toBeCloseTo(0.40918, 4)
  })

  it('stays between 0 and 1 for thousands of servers', () => {
    const chance = erlangC(2000, 1900)
    expect(chance).toBeGreaterThan(0)
    expect(chance).toBeLessThan(0.1)
  })
})

describe('the mean wait', () => {
  it('matches the M/M/1 formula ρ/(μ−λ)', () => {
    // 50 a second, 10 ms each: ρ = 0.5, so 0.5 / (100 − 50).
    expect(meanWaitSeconds(1, 50, 0.01)).toBeCloseTo(0.01, 10)
  })

  it('matches the M/M/c formula C/(cμ−λ)', () => {
    expect(meanWaitSeconds(2, 10, 0.1)).toBeCloseTo(1 / 3 / 10, 10)
  })

  it('stops growing at 99% load, where the backlog takes over', () => {
    expect(meanWaitSeconds(1, 500, 0.01)).toBeCloseTo(meanWaitSeconds(1, 99, 0.01), 10)
  })
})

describe('the backlog', () => {
  it('stays empty below capacity', () => {
    expect(stepQueue(0, 80, 100, 500)).toEqual({ backlog: 0, rejected: 0 })
  })

  it('grows by the excess each second, then turns the rest away', () => {
    expect(stepQueue(0, 150, 100, 120)).toEqual({ backlog: 50, rejected: 0 })
    expect(stepQueue(100, 150, 100, 120)).toEqual({ backlog: 120, rejected: 30 })
  })

  it('drains once traffic falls', () => {
    expect(stepQueue(70, 50, 100, 120)).toEqual({ backlog: 20, rejected: 0 })
  })
})
