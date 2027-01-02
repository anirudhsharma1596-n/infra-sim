// A queue: work that is done after the user already has an answer.
import { describe, expect, it } from 'vitest'
import { setupOf } from '../../src/catalog/setup.ts'
import type { ComponentType } from '../../src/catalog/types.ts'
import { connectionProblem } from '../../src/engine/design.ts'
import { runProfile } from '../../src/engine/load/profile.ts'
import { runLoad } from '../../src/engine/load/run.ts'
import type { LoadInput, NodeModel, ProfileJob, Visit } from '../../src/engine/load/types.ts'
import { VirtualClock } from '../../src/engine/logic/clock.ts'
import { runLogic } from '../../src/engine/logic/run.ts'
import type { Call, LogicJob, LogicRequest } from '../../src/engine/logic/types.ts'
import type { NetworkRules } from '../../src/engine/network.ts'
import type { Failure, Project } from '../../src/engine/project.ts'
import { lineOf, loadHandler } from '../../src/sandbox/compile.ts'

const host = () => ({
  clock: new VirtualClock(),
  nextTurn: () => new Promise<void>((resolve) => setImmediate(resolve)),
  load: loadHandler,
  lineOf,
})

const code: Record<string, string> = {
  api: `async function handle(req, send) { return send('app', req) }`,
  app: `async function handle(req, send) {
    if (req.path === '/status') return send('db', { op: 'get', key: 'order:1' })
    const queued = await send('queue', { order: 1 })
    return { status: queued.status, body: 'taken' }
  }`,
  worker: `async function handle(message, send) {
    const paid = await send('pay', { op: 'charge', order: message.order, amount: 5 })
    if (paid.status !== 200) return { status: 503, body: null }
    return send('db', { op: 'put', key: 'order:' + message.order, value: 'paid' })
  }`,
}

const node = (id: string, type: ComponentType) => ({ id, type, code: code[id] ?? '' })

const design = (edges: [string, string][], network?: NetworkRules): LogicJob['design'] => ({
  nodes: [
    node('users', 'users'),
    node('api', 'api-gateway'),
    node('app', 'app-server'),
    node('queue', 'queue'),
    node('worker', 'app-server'),
    node('pay', 'payment'),
    node('db', 'database'),
  ],
  edges: edges.map(([from, to]) => ({ from, to })),
  ...(network && { network }),
})

const wiring: [string, string][] = [
  ['users', 'api'],
  ['api', 'app'],
  ['app', 'queue'],
  ['app', 'db'],
  ['queue', 'worker'],
  ['worker', 'pay'],
  ['worker', 'db'],
]

const order: LogicRequest = { request: { path: '/order' }, entry: ['api-gateway'] }
const status: LogicRequest = { request: { path: '/status' }, entry: ['api-gateway'] }

const job = (requests: LogicRequest[], edges = wiring, network?: NetworkRules): LogicJob => ({
  kind: 'tests',
  seed: 1,
  design: design(edges, network),
  requests,
  data: { database: {}, storage: {}, recommendations: [] },
})

const run = (requests: LogicRequest[], edges = wiring, network?: NetworkRules) =>
  runLogic(job(requests, edges, network), host())

const find = (call: Call, component: string): Call | undefined =>
  call.component === component
    ? call
    : call.calls.map((child) => find(child, component)).find(Boolean)

describe('sending to a queue', () => {
  it('answers at once, before the payment is made', async () => {
    const [placed] = await run([order])

    expect(placed!.error).toBeNull()
    expect(placed!.response).toEqual({ status: 202, body: 'taken' })
    // The payment alone takes longer than the whole of the request.
    expect(placed!.timeMs).toBeLessThan(100)
    expect(find(placed!.trace, 'pay')!.startMs).toBeGreaterThanOrEqual(placed!.timeMs)
  })

  it('hands the message to the consumer, which does the work', async () => {
    const [placed, later] = await run([order, status])

    expect(find(placed!.trace, 'queue')!.calls.map((call) => call.component)).toEqual(['worker'])
    expect(find(placed!.trace, 'worker')!.status).toBe(200)
    expect(later!.response).toEqual({ status: 200, body: 'paid' })
  })

  it('takes the message even while the payment provider is down', async () => {
    const [placed] = await run([{ ...order, down: ['payment'] }])

    expect(placed!.response!.status).toBe(202)
    expect(find(placed!.trace, 'worker')!.status).toBe(503)
  })

  it('keeps a message nothing takes', async () => {
    const edges = wiring.filter(([from]) => from !== 'queue')
    const [placed, later] = await run([order, status], edges)

    expect(placed!.response!.status).toBe(202)
    expect(placed!.error).toBeNull()
    expect(later!.response!.status).toBe(404)
  })

  it('names the consumer’s mistake', async () => {
    const broken = job([order])
    broken.design.nodes.find((item) => item.id === 'worker')!.code =
      'async function handle(message) {\n  return missing\n}'

    const [placed] = await runLogic(broken, host())

    expect(placed!.response!.status).toBe(202)
    expect(placed!.error).toMatchObject({ component: 'worker', line: 2 })
  })
})

describe('a queue’s connections', () => {
  const project = {
    nodes: design([]).nodes.map((item) => ({ ...item, x: 0, y: 0, params: { aws: {}, azure: {} } })),
    edges: [{ from: 'queue', to: 'worker' }],
  } as unknown as Project

  it('has one consumer', () => {
    expect(connectionProblem(project, 'queue', 'app')).toContain('already has its consumer')
  })

  it('can’t lead back to whatever fills it', () => {
    expect(connectionProblem(project, 'worker', 'queue')).toContain('loop')
  })
})

describe('a queue and a private subnet', () => {
  const network: NetworkRules = { id: 'vpc', appPrivate: true, nat: 'one', endpoints: false }
  const behindBalancer: [string, string][] = wiring.map(([from, to]) =>
    from === 'users' ? [from, 'lb'] : from === 'api' ? ['lb', 'app'] : [from, to],
  )
  const withBalancer = (requests: LogicRequest[], rules: NetworkRules) => {
    const built = job(requests, behindBalancer, rules)
    built.design.nodes.push(node('lb', 'load-balancer'))
    return runLogic(built, host())
  }
  const viaBalancer: LogicRequest = { ...order, entry: ['load-balancer'] }

  it('lets the consumer fetch messages through NAT', async () => {
    const [placed] = await withBalancer([viaBalancer], network)

    expect(placed!.error).toBeNull()
    expect(find(placed!.trace, 'worker')!.via).toBe('vpc')
  })

  it('says when servers have no way to reach the queue', async () => {
    const [placed] = await withBalancer([viaBalancer], { ...network, nat: 'none' })

    expect(placed!.error!.message).toContain('private subnet')
  })
})

const profileJob = (): ProfileJob => ({
  kind: 'profile',
  seed: 1,
  design: design(wiring),
  requests: [
    {
      name: 'order',
      entry: ['api-gateway'],
      samples: [order.request, order.request],
      varies: 'users',
    },
  ],
  data: job([]).data,
})

describe('a profile with a queue', () => {
  it('marks the consumer’s work as done later, and when it failed', async () => {
    const [profile] = await runProfile(profileJob(), host())
    const queueOf = (visit: Visit): Visit | undefined =>
      visit.component === 'queue'
        ? visit
        : visit.stages.flat().map(queueOf).find(Boolean)
    // Some paths are turned away before they get as far as the queue.
    const all = profile!.variants.flatMap((variant) => queueOf(variant.root) ?? [])
    const delivered = all.filter((queue) => !queue.rejected)

    expect(all.every((queue) => queue.component === 'queue' && queue.later)).toBe(true)
    expect(delivered.some((queue) => !queue.stages[0]![0]!.failed)).toBe(true)
    expect(delivered.some((queue) => queue.stages[0]![0]!.failed)).toBe(true)
    // Whatever becomes of the payment, the user got their answer.
    for (const variant of profile!.variants) {
      expect(variant.ok).toBe(queueOf(variant.root)?.rejected === false)
    }
  })
})

const visit = (component: string, stages: Visit[][] = [], changes: Partial<Visit> = {}): Visit => ({
  component,
  side: 'read',
  rejected: false,
  stages,
  ...changes,
})

const pool = (servers: number, serviceMs: number): NodeModel => ({
  kind: 'pool',
  instances: 1,
  servers,
  serviceMs,
  spread: 0,
  queueMax: 1_000_000,
  memoryItems: 0,
})

/** Users, through an app and a queue, to a worker that calls a payment provider. */
function shop(concurrency: number, rps: number, failures: Failure[] = [], durationS = 120): LoadInput {
  const decision = (component: string, ok: boolean) =>
    ({ kind: 'call', component, side: 'read', ok }) as const
  const path = (paid: boolean) => {
    const pay = visit('pay', [], { rejected: !paid })
    const worker = visit('worker', [[pay]], paid ? {} : { failed: true })
    const queue = visit('queue', [[worker]], { later: true })
    return visit('users', [[visit('app', [[queue]])]])
  }

  return {
    seed: 1,
    traffic: { rps, mix: { order: 1 }, durationS, pattern: 'steady' },
    nodes: [
      { id: 'users', name: 'Users' },
      { id: 'app', name: 'App server' },
      { id: 'queue', name: 'Queue' },
      { id: 'worker', name: 'App server 2' },
      { id: 'pay', name: 'Payment provider' },
    ],
    models: {
      app: pool(100, 10),
      queue: { kind: 'queue', concurrency, serviceMs: 10, spread: 0 },
      worker: pool(100, 10),
      pay: pool(10_000, 1000),
    },
    profiles: [
      {
        name: 'order',
        groups: [],
        error: null,
        variants: [
          { decisions: [decision('pay', true)], root: path(true), ok: true },
          { decisions: [decision('pay', false)], root: path(false), ok: true },
        ],
      },
    ],
    requests: [{ name: 'order', label: 'Orders', p99Ms: 500 }],
    audience: { videos: 1, users: 1, skew: 0.8 },
    maxErrorRate: 0.001,
    hopMs: 0,
    timeoutMs: 60_000,
    failures,
  }
}

const backlogAt = (input: LoadInput) => {
  const result = runLoad(input)
  return { result, at: (second: number) => result.ticks[second]!.nodes.queue!.queue }
}

describe('a queue in the load test', () => {
  // A message takes 1.01 s, so 50 at a time is about 49 a second.
  it('keeps users’ latency clear of a slow consumer', () => {
    const { result } = backlogAt(shop(50, 20))

    expect(result.summary.types.order!.p99Ms).toBeLessThan(50)
    expect(result.summary.types.order!.errorRate).toBe(0)
    expect(result.queues).toEqual([{ component: 'queue', peakBacklog: 0, left: 0, oldestS: 0 }])
    expect(result.ticks[100]!.nodes.pay!.arrivals).toBeCloseTo(20, 5)
  })

  it('piles messages up when they arrive faster than they are handled', () => {
    const { result, at } = backlogAt(shop(10, 20))

    // 20 in and about 9.9 out, every second.
    expect(at(59) - at(49)).toBeCloseTo(101, -1)
    expect(result.queues![0]!.left).toBeGreaterThan(1000)
    expect(result.queues![0]!.oldestS).toBeGreaterThan(30)
    expect(result.ticks[100]!.nodes.pay!.arrivals).toBeCloseTo(9.9, 1)
    expect(result.summary.types.order!.errorRate).toBe(0)
    expect(result.events.map((event) => event.text).join(' ')).toContain('piling up in Queue')
    expect(result.events.at(-1)!.text).toContain('still waiting')
    expect(result.bottleneck.component).toBe('queue')
  })

  it('catches up after the payment provider was slow', () => {
    const slow: Failure = { kind: 'slow', target: 'pay', atS: 20, forS: 20, factor: 10 }
    const { result, at } = backlogAt(shop(50, 30, [slow]))

    expect(at(19)).toBe(0)
    expect(at(39)).toBeGreaterThan(300)
    expect(at(119)).toBe(0)
    expect(result.events.map((event) => event.text)).toContain('Queue has caught up.')
  })

  it('keeps messages while the consumer can’t do its work, and gets through them after', () => {
    const down: Failure = { kind: 'ai-down', target: 'pay', atS: 20, forS: 20 }
    const { result, at } = backlogAt(shop(50, 20, [down]))

    expect(at(39)).toBeCloseTo(400, -2)
    expect(at(119)).toBe(0)
    expect(result.summary.types.order!.errorRate).toBe(0)
  })

  // A consumer asks for its messages, so one that has stopped gets none.
  it('gives a stopped consumer’s messages to the ones still up', () => {
    const input = shop(50, 20, [{ kind: 'lose-zone', target: 'a', atS: 20, forS: 60 }])
    const worker = input.models.worker as Extract<NodeModel, { kind: 'pool' }>
    input.models.worker = {
      ...worker,
      instances: 2,
      fleet: {
        max: 0,
        zones: 2,
        startS: 180,
        scaleAt: 0.7,
        balancer: { pull: true, leastOutstanding: true, noticeS: 0, rejoinS: 0 },
      },
    }

    const result = runLoad(input)
    const words = result.events.map((event) => event.text).join(' ')

    expect(result.ticks[50]!.nodes.worker!.up).toBe(1)
    expect(result.ticks[50]!.nodes.worker!.rejected).toBe(0)
    expect(result.queues![0]!.peakBacklog).toBe(0)
    expect(words).not.toContain('load balancer')
  })

  it('treats the servers behind a queue that way', () => {
    const place = (id: string, type: ComponentType) => ({
      id,
      type,
      x: 0,
      y: 0,
      params: { aws: {}, azure: {} },
    })
    const project = {
      nodes: [place('queue', 'queue'), place('worker', 'app-server')],
      edges: [{ from: 'queue', to: 'worker' }],
    } as unknown as Project

    const { model } = setupOf(project, project.nodes[1]!)

    expect(model?.kind === 'pool' && model.fleet?.balancer).toMatchObject({ pull: true })
  })

  it('charges three requests for each message', () => {
    const input = shop(50, 20)
    input.billing = {
      averageRps: 10,
      natKbPerCall: 4,
      files: [],
      charges: {
        queue: [
          {
            kind: 'request',
            what: 'SQS requests',
            side: 'read',
            tiers: [{ upTo: null, usd: 0.4 }],
            per: 1_000_000,
            units: 3,
            source: null,
            estimate: false,
          },
        ],
      },
    }

    const cost = runLoad(input).cost!

    expect(cost.totalUsd).toBeCloseTo((10 * 730 * 3600 * 3 * 0.4) / 1_000_000, 6)
  })
})
