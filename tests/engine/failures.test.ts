import { describe, expect, it } from 'vitest'
import { runLoad } from '../../src/engine/load/run.ts'
import type { Fleet, LoadInput, NodeModel, Variant, Visit } from '../../src/engine/load/types.ts'
import type { Failure } from '../../src/engine/project.ts'

type Pool = Extract<NodeModel, { kind: 'pool' }>

const visit = (component: string, stages: Visit[][] = [], changes: Partial<Visit> = {}): Visit => ({
  component,
  side: 'read',
  rejected: false,
  stages,
  ...changes,
})

/** Servers that each take one request at a time, 10 ms each: 100 a second. */
const pool = (instances: number, changes: Partial<Pool> = {}): Pool => ({
  kind: 'pool',
  instances,
  servers: instances,
  serviceMs: 10,
  spread: 0,
  queueMax: 0,
  memoryItems: 0,
  ...changes,
})

const fleet = (changes: Partial<Fleet> = {}): Fleet => ({
  max: 0,
  zones: 1,
  startS: 10,
  scaleAt: 0.7,
  balancer: null,
  ...changes,
})

const balancer = { leastOutstanding: false, noticeS: 5, rejoinS: 10 }

const call = (component: string, ok = true) =>
  ({ kind: 'call', component, side: 'read', ok }) as const

/** A call that is answered, or turned away. */
const answeredOrNot = (component: string): Variant[] => [
  { decisions: [call(component)], root: visit('users', [[visit(component)]]), ok: true },
  {
    decisions: [call(component, false)],
    root: visit('users', [[visit(component, [], { rejected: true })]]),
    ok: false,
  },
]

function input(
  models: Record<string, NodeModel>,
  variants: Variant[],
  failures: Failure[],
  { rps = 50, durationS = 40 } = {},
): LoadInput {
  return {
    seed: 1,
    traffic: { rps, mix: { only: 1 }, durationS, pattern: 'steady' },
    nodes: Object.keys(models).map((id) => ({ id, name: id })),
    models,
    profiles: [{ name: 'only', groups: [], error: null, variants }],
    requests: [{ name: 'only', label: 'Requests', p99Ms: 500 }],
    audience: { videos: 1, users: 1, skew: 0.8 },
    maxErrorRate: 0.001,
    hopMs: 0,
    timeoutMs: 60_000,
    failures,
  }
}

const app = (model: Pool, failures: Failure[], traffic?: { rps?: number; durationS?: number }) =>
  runLoad(input({ app: model }, answeredOrNot('app'), failures, traffic))

const kill = (target: string, atS = 10, forS = 20): Failure => ({
  kind: 'kill-server',
  target,
  atS,
  forS,
})

/** The seconds of the run with any errors, as [first, last]. */
function broken(result: ReturnType<typeof runLoad>): [number, number] | null {
  const seconds = result.ticks.filter((tick) => tick.errorRate > 1e-6).map((tick) => tick.second)
  return seconds.length ? [seconds[0]!, seconds.at(-1)!] : null
}

const errorsAt = (result: ReturnType<typeof runLoad>, second: number) =>
  result.ticks[second]!.errorRate

describe('killing a server', () => {
  it('fails every request when it is the only one, until it is back', () => {
    const result = app(pool(1, { fleet: fleet() }), [kill('app')])
    expect(broken(result)).toEqual([10, 29])
    expect(errorsAt(result, 10)).toBe(1)
    expect(result.ticks[10]!.nodes.app!.up).toBe(0)
    expect(result.ticks[30]!.nodes.app!.up).toBe(1)
  })

  it('without a load balancer, keeps sending its share to the dead server', () => {
    const result = app(pool(2, { fleet: fleet() }), [kill('app')])
    expect(broken(result)).toEqual([10, 29])
    expect(errorsAt(result, 20)).toBeCloseTo(0.5, 6)
  })

  it('with a load balancer, stops once the health checks notice', () => {
    const result = app(pool(2, { fleet: fleet({ balancer }) }), [kill('app')])
    expect(broken(result)).toEqual([10, 14])
    expect(errorsAt(result, 12)).toBeCloseTo(0.5, 6)
  })

  it("doesn't count what goes to a dead server as load on the others", () => {
    const result = app(pool(2, { fleet: fleet() }), [kill('app')], { rps: 150 })
    expect(errorsAt(result, 20)).toBeCloseTo(0.5, 6)
    expect(result.ticks[20]!.nodes.app!.utilisation).toBeCloseTo(0.75, 6)
  })

  it('leaves the rest to carry the load', () => {
    const result = app(pool(2, { fleet: fleet({ balancer }) }), [kill('app')], { rps: 150 })
    expect(errorsAt(result, 20)).toBeCloseTo(1 / 3, 6)
    expect(result.ticks[20]!.nodes.app!.utilisation).toBeCloseTo(1.5, 6)
  })

  it('is replaced by Auto Scaling when the maximum allows more than the count', () => {
    const result = app(pool(1, { fleet: fleet({ max: 2 }) }), [kill('app', 10, 30)])
    expect(broken(result)).toEqual([10, 19])
  })

  it('says what happened', () => {
    const result = app(pool(2, { fleet: fleet({ balancer }) }), [kill('app')])
    expect(result.events.map((event) => [event.second, event.text])).toEqual([
      [10, 'A server in app stopped.'],
      [15, 'The load balancer stopped sending to the stopped server in app.'],
      [30, 'The stopped server in app is back.'],
    ])
  })

  describe('when the load balancer is too slow to notice', () => {
    const patient = fleet({ balancer: { ...balancer, noticeS: 60 } })
    const why = (end: string) =>
      `The load balancer didn't notice: it takes 60 s of failed health checks, and ${end}.`
    const said = (result: ReturnType<typeof runLoad>) =>
      result.events.map((event) => [event.second, event.text])

    it('says why, once the server is back', () => {
      const result = app(pool(2, { fleet: patient }), [kill('app')])
      expect(said(result)).toEqual([
        [10, 'A server in app stopped.'],
        [30, 'The stopped server in app is back.'],
        [30, why('the server in app was back after 20 s')],
      ])
    })

    it('says why at the end of a run, if the server is still down', () => {
      const result = app(pool(2, { fleet: patient }), [kill('app', 10, 100)])
      expect(said(result).at(-1)).toEqual([
        39,
        why('the run ended 30 s after the server in app stopped'),
      ])
    })

    it('says nothing when there was no other server to send to', () => {
      const result = app(pool(1, { fleet: patient }), [kill('app')])
      expect(result.events.map((event) => event.text)).toEqual([
        'A server in app stopped.',
        'The stopped server in app is back.',
      ])
    })

    it('says it once when several servers are lost together', () => {
      const model = pool(4, { fleet: { ...patient, zones: 2 } })
      const lose: Failure = { kind: 'lose-zone', target: 'a', atS: 10, forS: 20 }
      expect(said(app(model, [lose])).filter(([second]) => second === 30)).toEqual([
        [30, 'The stopped server in app is back.'],
        [30, why('the server in app was back after 20 s')],
      ])
    })
  })

  it('repeats exactly', () => {
    const once = app(pool(2, { spread: 0.5, fleet: fleet() }), [kill('app')])
    const again = app(pool(2, { spread: 0.5, fleet: fleet() }), [kill('app')])
    expect(again).toEqual(once)
  })
})

describe('slowing things down', () => {
  const slow: Failure = { kind: 'slow-server', target: 'app', atS: 0, forS: 40, factor: 5 }

  it('round robin keeps giving a slow server its share, so it overflows', () => {
    const result = app(pool(2, { fleet: fleet({ balancer }) }), [slow], { rps: 100 })
    // Half the requests go to a server that manages 20 of its 50 a second.
    expect(result.summary.errorRate).toBeCloseTo(0.3, 2)
  })

  it('least outstanding requests gives a slow server less', () => {
    const model = pool(2, { fleet: fleet({ balancer: { ...balancer, leastOutstanding: true } }) })
    const result = app(model, [slow], { rps: 100 })
    expect(result.summary.errorRate).toBe(0)
  })

  it('can slow a whole component', () => {
    const failure: Failure = { kind: 'slow', target: 'app', atS: 10, forS: 10, factor: 3 }
    const result = app(pool(1), [failure], { rps: 1 })
    expect(result.ticks[5]!.p50Ms!).toBeLessThan(11)
    expect(result.ticks[15]!.p50Ms!).toBeGreaterThan(29)
    expect(result.ticks[25]!.p50Ms!).toBeLessThan(11)
  })
})

describe('adding servers', () => {
  it('starts more when busy, and they take a while to be ready', () => {
    const model = pool(1, { fleet: fleet({ max: 3, startS: 5 }) })
    const result = app(model, [], { rps: 150, durationS: 20 })
    expect(errorsAt(result, 0)).toBeCloseTo(1 / 3, 6)
    expect(broken(result)).toEqual([0, 5])
    expect(result.ticks[10]!.nodes.app!.up).toBe(3)
  })
})

describe('losing a zone', () => {
  const lose: Failure = { kind: 'lose-zone', target: 'a', atS: 10, forS: 20 }

  it('takes every server in it', () => {
    expect(errorsAt(app(pool(2, { fleet: fleet() }), [lose]), 15)).toBe(1)
  })

  it('takes only half of servers spread over two', () => {
    expect(errorsAt(app(pool(2, { fleet: fleet({ zones: 2 }) }), [lose]), 15)).toBeCloseTo(0.5, 6)
  })

  it('leaves managed services running', () => {
    const db: NodeModel = { kind: 'limit', serviceMs: 1, spread: 0, readRps: 1000, writeRps: 0 }
    const result = runLoad(input({ db }, answeredOrNot('db'), [lose]))
    expect(broken(result)).toBeNull()
  })

  describe('private servers going out through NAT', () => {
    const through = { via: 'vpc' }
    const variants: Variant[] = [
      {
        decisions: [call('vpc'), call('ai')],
        root: visit('users', [[visit('ai', [], through)]]),
        ok: true,
      },
      {
        decisions: [call('vpc', false)],
        root: visit('users', [[visit('ai', [], { ...through, rejected: true, blocked: true })]]),
        ok: false,
      },
      {
        decisions: [call('vpc'), call('ai', false)],
        root: visit('users', [[visit('ai', [], { ...through, rejected: true })]]),
        ok: false,
      },
    ]
    const models = { ai: pool(1) }
    const withNat = (nat: 'one' | 'per-zone') =>
      runLoad({
        ...input(models, variants, [lose]),
        network: { id: 'vpc', nat, zones: 2 },
      })

    it('cuts them off when the only gateway is in that zone', () => {
      const result = withNat('one')
      expect(broken(result)).toEqual([10, 29])
      expect(result.ticks[15]!.nodes.ai!.arrivals).toBe(0)
    })

    it('keeps going with a gateway in each zone', () => {
      expect(broken(withNat('per-zone'))).toBeNull()
    })
  })
})

describe('caches', () => {
  const replicas = { replicas: 1, zones: 2, failoverS: 5, replaceS: 180 }
  const cache = (changes: Partial<Pool>) =>
    runLoad(input({ cache: pool(1, changes) }, answeredOrNot('cache'), [kill('cache')]))

  it('fails over to a replica in a few seconds', () => {
    expect(broken(cache({ replicas }))).toEqual([10, 14])
  })

  it('is gone until it is back when there is no replica', () => {
    expect(broken(cache({ replicas: { ...replicas, replicas: 0 } }))).toEqual([10, 29])
  })

  it('sends everything to the database after it is emptied, then refills', () => {
    const lookup = (hit: boolean) => ({ kind: 'lookup', group: 'items', hit }) as const
    const db: NodeModel = { kind: 'limit', serviceMs: 1, spread: 0, readRps: 1000, writeRps: 0 }
    const run = runLoad({
      ...input(
        { cache: pool(100, { memoryItems: 100_000 }), db },
        [
          {
            decisions: [call('cache'), lookup(true)],
            root: visit('users', [[visit('cache')]]),
            ok: true,
          },
          {
            decisions: [call('cache'), lookup(false), call('db')],
            root: visit('users', [[visit('cache')], [visit('db')]]),
            ok: true,
          },
        ],
        [{ kind: 'empty-cache', target: 'cache', atS: 30, forS: 1 }],
        { rps: 500, durationS: 60 },
      ),
      audience: { videos: 1000, users: 1000, skew: 0.8 },
      profiles: [
        {
          name: 'only',
          error: null,
          groups: [
            {
              id: 'items',
              holder: 'cache',
              inMemory: false,
              key: 'video:7',
              items: 'videos',
              ttlSeconds: null,
              filled: true,
            },
          ],
          variants: [
            {
              decisions: [call('cache'), lookup(true)],
              root: visit('users', [[visit('cache')]]),
              ok: true,
            },
            {
              decisions: [call('cache'), lookup(false), call('db')],
              root: visit('users', [[visit('cache')], [visit('db')]]),
              ok: true,
            },
          ],
        },
      ],
    })
    const asked = (second: number) => run.ticks[second]!.nodes.db!.arrivals
    expect(asked(29)).toBeLessThan(5)
    expect(asked(30)).toBeCloseTo(500, 0)
    expect(asked(59)).toBeLessThan(150)
  })
})

describe('the AI model', () => {
  it('turns everything away while it is down', () => {
    const ai: NodeModel = { kind: 'limit', serviceMs: 1, spread: 0, readRps: 1000, writeRps: 0 }
    const down: Failure = { kind: 'ai-down', target: 'ai', atS: 5, forS: 5 }
    expect(broken(runLoad(input({ ai }, answeredOrNot('ai'), [down])))).toEqual([5, 9])
  })
})

describe('provider limits', () => {
  it('turns away requests over the rate limit', () => {
    const result = app(pool(100, { maxRps: 25 }), [])
    expect(result.summary.errorRate).toBeCloseTo(0.5, 6)
  })

  it('gives up on what takes longer than the timeout', () => {
    const variants: Variant[] = [
      {
        decisions: [call('gateway'), call('app')],
        root: visit('users', [[visit('gateway', [[visit('app')]])]]),
        ok: true,
      },
    ]
    const models = { gateway: pool(10, { serviceMs: 1, timeoutMs: 5 }), app: pool(10) }
    expect(runLoad(input(models, variants, [])).summary.errorRate).toBe(1)
  })
})
