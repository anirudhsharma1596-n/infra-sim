// A rate limiter: four ways to decide what gets through, and what each does to
// the server behind it.
import { describe, expect, it } from 'vitest'
import { setupOf } from '../../src/catalog/setup.ts'
import { valuesOf } from '../../src/catalog/settings.ts'
import type { ComponentType } from '../../src/catalog/types.ts'
import { addNode, connectionProblem } from '../../src/engine/design.ts'
import { initialLimiter, stepLimiter, type LimiterRule } from '../../src/engine/load/limiter.ts'
import { runProfile } from '../../src/engine/load/profile.ts'
import { runLoad } from '../../src/engine/load/run.ts'
import type { LoadInput, NodeModel, ProfileJob, Visit } from '../../src/engine/load/types.ts'
import { VirtualClock } from '../../src/engine/logic/clock.ts'
import { runLogic } from '../../src/engine/logic/run.ts'
import type { LogicJob, LogicRequest } from '../../src/engine/logic/types.ts'
import type { NetworkRules } from '../../src/engine/network.ts'
import type { Project } from '../../src/engine/project.ts'
import { lineOf, loadHandler } from '../../src/sandbox/compile.ts'

type Algorithm = LimiterRule['algorithm']

const algorithms: Algorithm[] = ['fixed-window', 'sliding-window', 'token-bucket', 'leaky-bucket']

/** 10 a second, a window of 5 s (so 50 a window), a bucket of 20. */
const rule = (algorithm: Algorithm): LimiterRule => ({
  algorithm,
  rps: 10,
  windowS: 5,
  burst: 20,
})

/** What a limiter lets through and turns away, second by second. */
function pour(limit: LimiterRule, arrivals: number[]) {
  let state = initialLimiter(limit)
  return arrivals.map((count, second) => {
    const step = stepLimiter(limit, state, count, second)
    state = step.state
    return { passed: step.passed, rejected: step.rejected, waiting: state.waiting }
  })
}

const passed = (limit: LimiterRule, arrivals: number[]) =>
  pour(limit, arrivals).map((second) => second.passed)

const flood = (seconds: number, each: number) => Array<number>(seconds).fill(each)

const total = (values: number[]) => values.reduce((sum, value) => sum + value, 0)

describe('a fixed window', () => {
  const limit = rule('fixed-window')

  it('lets requests through until the window is used up, then refuses', () => {
    expect(passed(limit, flood(10, 30))).toEqual([30, 20, 0, 0, 0, 30, 20, 0, 0, 0])
  })

  it('lets twice the limit through where two windows meet', () => {
    expect(passed(limit, [0, 0, 0, 0, 80, 80, 80])).toEqual([0, 0, 0, 0, 50, 50, 0])
  })
})

describe('a sliding window', () => {
  const limit = rule('sliding-window')

  it('waits until the oldest requests are a window old', () => {
    expect(passed(limit, [0, 0, 0, 0, 80, 80, 80, 80, 80, 80])).toEqual([
      0, 0, 0, 0, 50, 0, 0, 0, 0, 50,
    ])
  })

  it('never lets more than the limit through in any window', () => {
    const arrivals = Array.from({ length: 60 }, (_, i) => (i * 37) % 41)
    const through = passed(limit, arrivals)
    for (let from = 0; from + 5 <= through.length; from++) {
      expect(total(through.slice(from, from + 5))).toBeLessThanOrEqual(50)
    }
  })
})

describe('a token bucket', () => {
  const limit = rule('token-bucket')

  it('lets a burst through, then settles to a steady rate', () => {
    expect(passed(limit, flood(5, 100))).toEqual([30, 10, 10, 10, 10])
  })

  it('saves up tokens while it is quiet, but no more than it holds', () => {
    expect(passed(limit, [100, 0, 100])).toEqual([30, 0, 20])
    expect(passed(limit, [100, 0, 0, 0, 0, 100])).toEqual([30, 0, 0, 0, 0, 30])
  })
})

describe('a leaky bucket', () => {
  const limit = rule('leaky-bucket')

  it('keeps what it has no time for waiting, and refuses what doesn’t fit', () => {
    expect(pour(limit, [100, 0, 0, 0])).toEqual([
      { passed: 10, rejected: 70, waiting: 20 },
      { passed: 10, rejected: 0, waiting: 10 },
      { passed: 10, rejected: 0, waiting: 0 },
      { passed: 0, rejected: 0, waiting: 0 },
    ])
  })
})

describe('traffic under the limit', () => {
  it('goes straight through all four', () => {
    for (const algorithm of algorithms) {
      expect(passed(rule(algorithm), flood(20, 8)), algorithm).toEqual(flood(20, 8))
    }
  })
})

const visit = (component: string, stages: Visit[][] = [], rejected = false): Visit => ({
  component,
  side: 'read',
  rejected,
  stages,
})

const limiter = (changes: Partial<LimiterRule> = {}): NodeModel => ({
  kind: 'limiter',
  algorithm: 'token-bucket',
  rps: 100,
  windowS: 10,
  burst: 200,
  serviceMs: 1,
  spread: 0,
  ...changes,
})

const server: NodeModel = {
  kind: 'pool',
  instances: 1,
  servers: 100,
  serviceMs: 10,
  spread: 0,
  queueMax: 0,
  memoryItems: 0,
}

/** Users calling a rate limiter that stands in front of an app server. */
function limited(
  model: NodeModel,
  rps: number,
  { durationS = 60, pattern = 'steady' as 'steady' | 'spike' } = {},
): LoadInput {
  const call = (component: string, ok: boolean) =>
    ({ kind: 'call', component, side: 'read', ok }) as const
  return {
    seed: 1,
    traffic: { rps, mix: { only: 1 }, durationS, pattern },
    nodes: [
      { id: 'users', name: 'Users' },
      { id: 'limiter', name: 'Rate limiter' },
      { id: 'app', name: 'App server' },
    ],
    models: { limiter: model, app: server },
    profiles: [
      {
        name: 'only',
        groups: [],
        error: null,
        variants: [
          {
            decisions: [call('limiter', true), call('app', true)],
            root: visit('users', [[visit('limiter', [[visit('app')]])]]),
            ok: true,
          },
          {
            decisions: [call('limiter', false)],
            root: visit('users', [[visit('limiter', [], true)]]),
            ok: false,
          },
        ],
      },
    ],
    requests: [{ name: 'only', label: 'Requests', p99Ms: 500 }],
    audience: { videos: 1, users: 1, skew: 0.8 },
    maxErrorRate: 0.01,
    hopMs: 0,
    timeoutMs: 60_000,
  }
}

/** Requests a second reaching one component, over the run. */
const reaching = (result: ReturnType<typeof runLoad>, id: string) =>
  result.ticks.map((tick) => Math.round(tick.nodes[id]!.arrivals))

describe('a load run with a rate limiter', () => {
  it('sends the server behind it traffic in jumps with a fixed window', () => {
    const result = runLoad(limited(limiter({ algorithm: 'fixed-window' }), 300, { durationS: 20 }))
    const jump = [300, 300, 300, 100, 0, 0, 0, 0, 0, 0]

    expect(reaching(result, 'app')).toEqual([...jump, ...jump])
    expect(result.summary.errorRate).toBeCloseTo(2 / 3, 5)
  })

  it('evens traffic out with a token bucket, after the first burst', () => {
    const result = runLoad(limited(limiter(), 300, { durationS: 20 }))

    expect(reaching(result, 'app')).toEqual([300, ...flood(19, 100)])
    expect(reaching(result, 'limiter')).toEqual(flood(20, 300))
  })

  it('keeps the server calm with a leaky bucket, and requests wait', () => {
    const leaky = runLoad(limited(limiter({ algorithm: 'leaky-bucket' }), 300, { durationS: 20 }))
    const token = runLoad(limited(limiter(), 300, { durationS: 20 }))

    expect(reaching(leaky, 'app')).toEqual(flood(20, 100))
    // 200 wait in line, and 100 leave it each second.
    expect(leaky.ticks[10]!.nodes.limiter!.queue).toBeCloseTo(200, 5)
    expect(leaky.summary.p50Ms!).toBeGreaterThan(2000)
    expect(token.summary.p50Ms!).toBeLessThan(100)
  })

  it('lets the line empty after a spike has passed', () => {
    const model = limiter({ algorithm: 'leaky-bucket' })
    const result = runLoad(limited(model, 300, { durationS: 60, pattern: 'spike' }))
    const app = reaching(result, 'app')

    // 90 a second before and after, 300 from second 24 to 35.
    expect(app[23]).toBe(90)
    expect(Math.max(...app)).toBe(100)
    expect(reaching(result, 'limiter')[36]).toBe(90)
    expect(app[36]).toBe(100)
    expect(result.ticks[36]!.nodes.limiter!.queue).toBeGreaterThan(0)
    expect(result.ticks.at(-1)!.nodes.limiter!.queue).toBeCloseTo(0, 5)
  })

  it('tells a fixed window from a sliding one when a spike crosses two windows', () => {
    // The spike starts at second 24, in the window of seconds 20 to 29.
    const through = (algorithm: Algorithm) => {
      const result = runLoad(
        limited(limiter({ algorithm }), 300, { durationS: 60, pattern: 'spike' }),
      )
      return total(reaching(result, 'app').slice(24, 34))
    }

    expect(through('fixed-window')).toBeGreaterThan(1300)
    expect(through('sliding-window')).toBeLessThanOrEqual(1000)
  })

  it('changes nothing when traffic stays under the limit', () => {
    const results = algorithms.map((algorithm) =>
      runLoad(limited(limiter({ algorithm }), 80, { durationS: 30 })),
    )
    for (const result of results) {
      expect(reaching(result, 'app')).toEqual(flood(30, 80))
      expect(result.summary.errorRate).toBe(0)
      expect(result.summary.p99Ms).toBe(results[0]!.summary.p99Ms)
    }
  })

  it('names the limiter when it is what turns requests away', () => {
    const result = runLoad(limited(limiter(), 300, { durationS: 20 }))

    expect(result.bottleneck.component).toBe('limiter')
    expect(result.bottleneck.text).toContain('Rate limiter')
    expect(result.bottleneck.text).toContain('100')
    expect(result.bottleneck.text).not.toContain('Rate limiter is overloaded')
  })
})

const host = () => ({
  clock: new VirtualClock(),
  nextTurn: () => new Promise<void>((resolve) => setImmediate(resolve)),
  load: loadHandler,
  lineOf,
})

const code = `async function handle(req, send) { return { status: 200, body: 'hello' } }`

const node = (id: string, type: ComponentType) => ({ id, type, code: id === 'app' ? code : '' })

const design = (network?: NetworkRules): LogicJob['design'] => ({
  nodes: [node('users', 'users'), node('limiter', 'rate-limiter'), node('app', 'app-server')],
  edges: [
    { from: 'users', to: 'limiter' },
    { from: 'limiter', to: 'app' },
  ],
  ...(network && { network }),
})

const data = { database: {}, storage: {}, recommendations: [] }

const hello: LogicRequest = { request: { path: '/hello' }, entry: ['api-gateway'] }

describe('a rate limiter in a design', () => {
  it('passes a request on, and can be the front door', async () => {
    const [run] = await runLogic(
      { kind: 'tests', seed: 1, design: design(), requests: [hello], data },
      host(),
    )

    expect(run!.error).toBeNull()
    expect(run!.response).toEqual({ status: 200, body: 'hello' })
    expect(run!.trace.calls[0]!.calls[0]!.component).toBe('app')
  })

  it('can call an app server in a private subnet', async () => {
    const network: NetworkRules = { id: 'vpc', appPrivate: true, nat: 'one', endpoints: false }
    const [run] = await runLogic(
      { kind: 'tests', seed: 1, design: design(network), requests: [hello], data },
      host(),
    )

    expect(run!.response!.status).toBe(200)
  })

  it('answers 429 when it turns a request away', async () => {
    const job: ProfileJob = {
      kind: 'profile',
      seed: 1,
      design: design(),
      requests: [
        {
          name: 'hello',
          entry: ['api-gateway'],
          samples: [{ path: '/hello' }, { path: '/hello' }],
          varies: 'videos',
        },
      ],
      data,
    }
    const [profile] = await runProfile(job, host())
    const refused = profile!.variants.find((variant) => !variant.ok)!

    expect(refused.root.stages[0]![0]).toMatchObject({ component: 'limiter', rejected: true })
    expect(refused.root.stages[0]![0]!.stages).toEqual([])
  })
})

const project = (): Project => {
  let result: Project = {
    version: 1,
    scenarioId: 'blank',
    provider: 'aws',
    seed: 1,
    nodes: [{ id: 'users', type: 'users', x: 0, y: 0, params: { aws: {}, azure: {} } }],
    edges: [],
    traffic: { rps: 100, mix: {}, durationS: 60, pattern: 'steady', averageRps: 500 },
    failures: [],
    requests: [],
    records: '',
  }
  for (const type of ['rate-limiter', 'app-server', 'database'] as const) {
    result = addNode(result, type, { x: 0, y: 0 }).project
  }
  return result
}

describe('the rate limiter box', () => {
  it('can be added as one of its four types', () => {
    const added = addNode(project(), 'rate-limiter', { x: 0, y: 0 }, { algorithm: 'leaky-bucket' })
    const box = added.project.nodes.at(-1)!

    expect(added.id).toBe('limiter2')
    expect(valuesOf('rate-limiter', box.params.aws).algorithm).toBe('leaky-bucket')
  })

  it('is a token bucket unless another type is asked for', () => {
    expect(valuesOf('rate-limiter', {}).algorithm).toBe('token-bucket')
  })

  it('takes requests from Users and sends them to one place', () => {
    const design = project()
    expect(connectionProblem(design, 'users', 'limiter')).toBeNull()
    const wired = { ...design, edges: [{ from: 'limiter', to: 'app' }] }
    expect(connectionProblem(wired, 'limiter', 'db')).toContain('already')
  })

  it('runs on two small servers of your own, and says which numbers are estimates', () => {
    const design = project()
    const box = design.nodes.find((item) => item.type === 'rate-limiter')!
    const { model, charges, numbers } = setupOf(design, box)

    expect(model).toMatchObject({ kind: 'limiter', algorithm: 'token-bucket', rps: 1000 })
    expect(charges[0]).toMatchObject({ kind: 'hourly', units: 2 })
    expect(numbers.find((item) => item.label.startsWith('Time'))!.fact.estimate).toBe(true)
  })
})
