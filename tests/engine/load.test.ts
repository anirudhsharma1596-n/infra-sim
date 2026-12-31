import { describe, expect, it } from 'vitest'
import { rateAt, runLoad } from '../../src/engine/load/run.ts'
import type { LoadInput, NodeModel, Visit } from '../../src/engine/load/types.ts'

const visit = (component: string, stages: Visit[][] = [], rejected = false): Visit => ({
  component,
  side: 'read',
  rejected,
  stages,
})

const pool = (changes: Partial<Extract<NodeModel, { kind: 'pool' }>> = {}): NodeModel => ({
  kind: 'pool',
  instances: 1,
  servers: 1,
  serviceMs: 10,
  spread: 0,
  queueMax: 0,
  memoryItems: 0,
  ...changes,
})

/** Users calling one component. */
function single(model: NodeModel, rps: number, durationS = 60, seed = 1): LoadInput {
  const decision = (ok: boolean) => ({ kind: 'call', component: 'app', side: 'read', ok }) as const
  return {
    seed,
    traffic: { rps, mix: { only: 1 }, durationS, pattern: 'steady' },
    nodes: [
      { id: 'users', name: 'Users' },
      { id: 'app', name: 'App server' },
    ],
    models: { app: model },
    profiles: [
      {
        name: 'only',
        groups: [],
        error: null,
        variants: [
          { decisions: [decision(true)], root: visit('users', [[visit('app')]]), ok: true },
          {
            decisions: [decision(false)],
            root: visit('users', [[visit('app', [], true)]]),
            ok: false,
          },
        ],
      },
    ],
    requests: [{ name: 'only', label: 'Requests', p99Ms: 500 }],
    audience: { videos: 1, users: 1, skew: 0.8 },
    maxErrorRate: 0.001,
    hopMs: 0,
    // Long, so that only the timeout test is about timeouts.
    timeoutMs: 60_000,
  }
}

const within = (actual: number, expected: number, share: number) =>
  expect(Math.abs(actual - expected) / expected).toBeLessThan(share)

describe('sampled latency against theory', () => {
  // One server, 10 ms of work, 50 a second: half the requests wait, and those
  // that do wait 20 ms on average, spread exponentially.
  const result = runLoad(single(pool(), 50, 120))

  it('has the M/M/1 mean: service plus wait', () => {
    within(result.summary.meanMs!, 20, 0.03)
  })

  it('has the M/M/1 99th percentile', () => {
    within(result.summary.p99Ms!, 10 + 20 * Math.log(50), 0.04)
  })

  it('has the median of a queue where half do not wait', () => {
    within(result.summary.p50Ms!, 10, 0.03)
  })

  it('keeps the mean service time when service times vary', () => {
    const varied = runLoad(single(pool({ spread: 0.5 }), 50, 120))
    within(varied.summary.meanMs!, 20, 0.03)
  })

  it('adds two network hops for each call', () => {
    const near = runLoad(single(pool(), 1))
    const far = runLoad({ ...single(pool(), 1), hopMs: 25 })
    within(far.summary.p50Ms!, near.summary.p50Ms! + 50, 0.02)
  })
})

describe('overload', () => {
  it('turns away exactly the excess when nothing can queue', () => {
    const result = runLoad(single(pool(), 150))
    expect(result.summary.errorRate).toBeCloseTo(1 / 3, 6)
    expect(result.ticks[0]!.throughput).toBeCloseTo(100, 6)
    expect(result.summary.nodes.app!.peakUtilisation).toBeCloseTo(1.5, 6)
  })

  it('fills the queue first, and the wait grows with it', () => {
    const result = runLoad(single(pool({ queueMax: 200 }), 150, 10))
    const errors = result.ticks.map((tick) => tick.errorRate)
    expect(errors.slice(0, 4)).toEqual([0, 0, 0, 0])
    expect(errors.at(-1)).toBeCloseTo(1 / 3, 6)
    expect(result.ticks[3]!.p50Ms!).toBeGreaterThan(result.ticks[0]!.p50Ms!)
    // A full queue of 200 takes 2 s to clear at 100 a second.
    expect(result.ticks.at(-1)!.p50Ms!).toBeGreaterThan(1900)
    expect(result.ticks.at(-1)!.nodes.app!.queue).toBeGreaterThanOrEqual(200)
  })

  it('counts requests slower than the timeout as errors', () => {
    const result = runLoad({ ...single(pool(), 1), timeoutMs: 5 })
    expect(result.summary.errorRate).toBe(1)
    expect(result.summary.p99Ms).toBeNull()
  })

  it('names the overloaded component and says why', () => {
    const { bottleneck } = runLoad(single(pool(), 150))
    expect(bottleneck.component).toBe('app')
    expect(bottleneck.text).toBe(
      'App server is overloaded: 150 requests/s asked, 100 possible. 33% are turned away.',
    )
  })

  it('says so when nothing is near its limit', () => {
    expect(runLoad(single(pool(), 10)).bottleneck.text).toBe(
      'No bottleneck. The busiest component is App server, at 10%.',
    )
  })
})

describe('a chain of components', () => {
  /** Users → App server (100/s) → Database (1,000 reads/s, no writes). */
  const chain = (rps: number): LoadInput => {
    const input = single(pool(), rps, 5)
    const call = (component: string, ok: boolean) =>
      ({ kind: 'call', component, side: 'read', ok }) as const
    return {
      ...input,
      models: {
        app: pool(),
        db: { kind: 'limit', serviceMs: 1, spread: 0, readRps: 1000, writeRps: 0 },
      },
      profiles: [
        {
          ...input.profiles[0]!,
          variants: [
            {
              decisions: [call('app', true), call('db', true)],
              root: visit('users', [[visit('app', [[visit('db')]])]]),
              ok: true,
            },
            {
              decisions: [call('app', true), call('db', false)],
              root: visit('users', [[visit('app', [[visit('db', [], true)]])]]),
              ok: false,
            },
            {
              decisions: [call('app', false)],
              root: visit('users', [[visit('app', [], true)]]),
              ok: false,
            },
          ],
        },
      ],
    }
  }

  it('sends on only what was not turned away, from the first second', () => {
    const result = runLoad(chain(200))
    expect(result.ticks.map((tick) => tick.nodes.db!.arrivals)).toEqual([100, 100, 100, 100, 100])
  })

  it('sends on only what was not turned away when the traffic jumps', () => {
    const input = chain(200)
    input.traffic = { ...input.traffic, durationS: 10, pattern: 'spike' }
    const result = runLoad(input)
    // 60 a second, but 200 in seconds 4 and 5, of which the app server takes 100.
    expect(result.ticks.map((tick) => tick.nodes.db!.arrivals)).toEqual([
      60, 60, 60, 60, 100, 100, 60, 60, 60, 60,
    ])
  })

  it('leaves a side with no capacity and no traffic idle', () => {
    expect(runLoad(chain(10)).summary.nodes.db!.peakUtilisation).toBeCloseTo(0.01, 6)
  })
})

describe('repeatability', () => {
  const input = single(pool({ spread: 0.5, queueMax: 50 }), 90, 30)

  it('gives the same output for the same seed', () => {
    expect(runLoad(input)).toEqual(runLoad(input))
  })

  it('samples differently with another seed', () => {
    expect(runLoad({ ...input, seed: 2 }).summary.meanMs).not.toBe(runLoad(input).summary.meanMs)
  })

  it('runs 10 minutes of traffic in under 2 seconds', () => {
    const start = performance.now()
    runLoad(single(pool({ spread: 0.5 }), 90, 600))
    expect(performance.now() - start).toBeLessThan(2000)
  })
})

describe('traffic patterns', () => {
  const traffic = { rps: 1000, mix: {}, durationS: 100 }

  it('holds steady', () => {
    expect(rateAt({ ...traffic, pattern: 'steady' }, 40)).toBe(1000)
  })

  it('ramps from a tenth of the peak to the peak', () => {
    expect(rateAt({ ...traffic, pattern: 'ramp' }, 0)).toBe(100)
    expect(rateAt({ ...traffic, pattern: 'ramp' }, 99)).toBeCloseTo(1000, 6)
  })

  it('spikes to the peak in the middle fifth', () => {
    const at = (second: number) => rateAt({ ...traffic, pattern: 'spike' }, second)
    expect([at(39), at(40), at(59), at(60)]).toEqual([300, 1000, 1000, 300])
  })
})
