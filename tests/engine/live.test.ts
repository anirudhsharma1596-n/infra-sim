// What a learner changes while a run plays: the run is worked out again, and
// every second before the change has to come out exactly as it did.
import { describe, expect, it } from 'vitest'
import { runLoad } from '../../src/engine/load/run.ts'
import { soFar } from '../../src/engine/load/soFar.ts'
import type {
  Fleet,
  LiveChange,
  LoadInput,
  NodeModel,
  Variant,
  Visit,
} from '../../src/engine/load/types.ts'
import type { Failure, Project } from '../../src/engine/project.ts'

type Pool = Extract<NodeModel, { kind: 'pool' }>

const visit = (component: string, stages: Visit[][] = [], rejected = false): Visit => ({
  component,
  side: 'read',
  rejected,
  stages,
})

const call = (ok: boolean) => ({ kind: 'call', component: 'app', side: 'read', ok }) as const

const variants: Variant[] = [
  { decisions: [call(true)], root: visit('users', [[visit('app')]]), ok: true },
  { decisions: [call(false)], root: visit('users', [[visit('app', [], true)]]), ok: false },
]

const fleet = (changes: Partial<Fleet> = {}): Fleet => ({
  max: 0,
  zones: 1,
  startS: 10,
  scaleAt: 0.7,
  balancer: null,
  ...changes,
})

/** Servers that each take one request at a time, 10 ms each: 100 a second. */
const pool = (instances: number, changes: Partial<Fleet> = {}): Pool => ({
  kind: 'pool',
  instances,
  servers: instances,
  serviceMs: 10,
  spread: 0,
  queueMax: 20,
  memoryItems: 0,
  fleet: fleet(changes),
})

interface Options {
  instances?: number
  rps?: number
  durationS?: number
  pattern?: Project['traffic']['pattern']
  changes?: LiveChange[]
  failures?: Failure[]
  fleet?: Partial<Fleet>
  untilS?: number
}

function run({
  instances = 2,
  rps = 150,
  durationS = 60,
  pattern = 'steady',
  changes,
  failures,
  fleet,
  untilS,
}: Options = {}) {
  const input: LoadInput = {
    seed: 1,
    traffic: { rps, mix: { only: 1 }, durationS, pattern },
    nodes: [{ id: 'app', name: 'app' }],
    models: { app: pool(instances, fleet) },
    profiles: [{ name: 'only', groups: [], error: null, variants }],
    requests: [{ name: 'only', label: 'Requests', p99Ms: 500 }],
    audience: { videos: 1, users: 1, skew: 0.8 },
    maxErrorRate: 0.001,
    hopMs: 0,
    timeoutMs: 60_000,
    failures,
    changes,
    untilS,
  }
  return runLoad(input)
}

const app = (result: ReturnType<typeof run>, second: number) => result.ticks[second]!.nodes.app!

const add = (atS: number): LiveChange => ({ kind: 'add-server', atS, target: 'app' })
const remove = (atS: number): LiveChange => ({ kind: 'remove-server', atS, target: 'app' })
const traffic = (atS: number, rps: number): LiveChange => ({ kind: 'traffic', atS, rps })

const said = (result: ReturnType<typeof run>) =>
  result.events.map((event) => `${event.second} ${event.text}`)

describe('changing the traffic', () => {
  it('takes effect from its second and leaves the past alone', () => {
    const before = run()
    const after = run({ changes: [traffic(20, 400)] })

    expect(after.ticks.slice(0, 20)).toEqual(before.ticks.slice(0, 20))
    expect(after.ticks[19]!.offered).toBe(150)
    expect(after.ticks[20]!.offered).toBe(400)
    expect(after.ticks[59]!.offered).toBe(400)
    expect(after.ticks[30]!.errorRate).toBeGreaterThan(0.4)
  })

  it('goes by the latest change, which replaces the traffic pattern', () => {
    const result = run({ pattern: 'spike', changes: [traffic(5, 300), traffic(15, 80)] })

    expect(result.ticks[4]!.offered).toBe(45)
    expect(result.ticks[10]!.offered).toBe(300)
    // The spike would have been at second 30.
    expect(result.ticks[30]!.offered).toBe(80)
  })

  it('says so', () => {
    expect(said(run({ changes: [traffic(20, 4000)] }))).toContain(
      '20 You changed the traffic to 4,000 requests/s.',
    )
  })
})

describe('adding a server', () => {
  it('helps only once it is ready', () => {
    const before = run({ rps: 250 })
    const after = run({ rps: 250, changes: [add(20)] })

    expect(after.ticks.slice(0, 20)).toEqual(before.ticks.slice(0, 20))
    expect(app(after, 29).of).toBe(2)
    expect(app(after, 30).of).toBe(3)
    expect(app(after, 29).utilisation).toBeCloseTo(1.25, 2)
    expect(app(after, 30).utilisation).toBeCloseTo(0.83, 2)
    expect(said(after)).toContain('20 You added a server to app. It is ready in 10 s.')
  })

  it('can be done more than once', () => {
    const result = run({ changes: [add(5), add(5)] })

    expect(app(result, 15).of).toBe(4)
  })
})

describe('removing a server', () => {
  it('takes its capacity away at once, and leaves the past alone', () => {
    const before = run({ instances: 3 })
    const after = run({ instances: 3, changes: [remove(20)] })

    expect(after.ticks.slice(0, 20)).toEqual(before.ticks.slice(0, 20))
    expect(app(after, 20).of).toBe(2)
    expect(said(after)).toContain('20 You removed a server from app.')
  })

  it('never takes the last one', () => {
    const result = run({ instances: 2, changes: [remove(5), remove(6), remove(7)] })

    expect(app(result, 30).of).toBe(1)
    expect(said(result).filter((line) => line.includes('removed'))).toHaveLength(1)
  })

  it('cancels one that is still starting before one that is working', () => {
    const result = run({ changes: [add(5), remove(8)] })

    expect(app(result, 10).of).toBe(2)
    expect(app(result, 40).of).toBe(2)
  })
})

describe('ending a failure early', () => {
  const kill = (forS: number): Failure => ({ kind: 'kill-server', target: 'app', atS: 10, forS })

  it('leaves the past as it was', () => {
    const long = run({ failures: [kill(600)] })
    const ended = run({ failures: [kill(15)] })

    expect(ended.ticks.slice(0, 25)).toEqual(long.ticks.slice(0, 25))
    expect(app(long, 30).up).toBe(1)
    expect(app(ended, 30).up).toBe(2)
  })
})

describe('a removal while Auto Scaling replaces a server', () => {
  it('takes the stopped one and keeps the replacement', () => {
    const result = run({
      rps: 50,
      fleet: { max: 3 },
      failures: [{ kind: 'kill-server', target: 'app', atS: 10, forS: 600 }],
      changes: [remove(12)],
    })

    expect(app(result, 40)).toMatchObject({ up: 2, of: 2 })
  })
})

describe('each second', () => {
  it('says whether each kind of request met its target', () => {
    const result = run({ changes: [traffic(20, 400)] })

    expect(result.ticks[19]!.types!.only).toMatchObject({ errorRate: 0, meets: true })
    expect(result.ticks[20]!.types!.only!.meets).toBe(false)
  })
})

describe('stopping part of the way', () => {
  it('gives the results of the seconds that were played', () => {
    const whole = run({ pattern: 'spike' })
    const stopped = run({ pattern: 'spike', untilS: 20 })

    // The spike, from second 24, never happened.
    expect(stopped.ticks).toEqual(whole.ticks.slice(0, 20))
    expect(stopped.summary.nodes.app!.peakArrivals).toBe(45)
    expect(stopped.summary.errorRate).toBe(0)
    expect(whole.summary.errorRate).toBe(0)
    expect(stopped.summary.throughput).toBeCloseTo(45, 6)
  })
})

describe('the run so far', () => {
  it('holds nothing from later seconds', () => {
    const result = run({ changes: [traffic(20, 400)] })
    const early = soFar(result, 9)

    expect(early.ticks).toHaveLength(10)
    expect(early.events).toEqual([])
    expect(early.summary.nodes.app!.peakArrivals).toBe(150)
    expect(soFar(result, 20).summary.nodes.app!.peakArrivals).toBe(400)
    expect(soFar(result, 20).events).toHaveLength(1)
  })
})
