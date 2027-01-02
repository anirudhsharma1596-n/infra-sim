// Notifications: one message sent, and everything it points to gets a copy.
import { describe, expect, it } from 'vitest'
import type { ComponentType } from '../../src/catalog/types.ts'
import { connectionProblem } from '../../src/engine/design.ts'
import { runProfile } from '../../src/engine/load/profile.ts'
import { runLoad } from '../../src/engine/load/run.ts'
import type { LoadInput, NodeModel, ProfileJob, Visit } from '../../src/engine/load/types.ts'
import { VirtualClock } from '../../src/engine/logic/clock.ts'
import { codeFor } from '../../src/engine/logic/job.ts'
import { runLogic } from '../../src/engine/logic/run.ts'
import type { Call, LogicJob, LogicRequest, Scenario } from '../../src/engine/logic/types.ts'
import type { NetworkRules } from '../../src/engine/network.ts'
import type { Project } from '../../src/engine/project.ts'
import { lineOf, loadHandler } from '../../src/sandbox/compile.ts'
import { messageSchema } from '../../src/sandbox/messages.ts'

const host = () => ({
  clock: new VirtualClock(),
  nextTurn: () => new Promise<void>((resolve) => setImmediate(resolve)),
  load: loadHandler,
  lineOf,
})

const mailer = `async function handle(message, send) {
  return send('mail', { op: 'email', to: message.user, text: 'Thank you' })
}`

const code: Record<string, string> = {
  app: `async function handle(req, send) {
    const told = await send('topic', { user: 'alice' })
    return { status: told.status, body: 'taken' }
  }`,
  worker: mailer,
  second: `async function handle(message, send) {
    return send('db', { op: 'put', key: 'packing:' + message.user, value: 'packing' })
  }`,
}

const node = (id: string, type: ComponentType) => ({ id, type, code: code[id] ?? '' })

const design = (edges: [string, string][], network?: NetworkRules): LogicJob['design'] => ({
  nodes: [
    node('users', 'users'),
    node('app', 'app-server'),
    node('topic', 'notifications'),
    node('queue', 'queue'),
    node('worker', 'app-server'),
    node('second', 'app-server'),
    node('mail', 'email-sms'),
    node('db', 'database'),
  ],
  edges: edges.map(([from, to]) => ({ from, to })),
  ...(network && { network }),
})

/** One listener behind a queue, and one told straight away. */
const wiring: [string, string][] = [
  ['users', 'app'],
  ['app', 'topic'],
  ['topic', 'queue'],
  ['queue', 'worker'],
  ['topic', 'second'],
  ['worker', 'mail'],
  ['second', 'db'],
]

const order: LogicRequest = { request: { path: '/order' }, entry: ['load-balancer'], to: 'app' }

const job = (edges = wiring, network?: NetworkRules, requests = [order]): LogicJob => ({
  kind: 'tests',
  seed: 1,
  design: design(edges, network),
  requests,
  data: { database: {}, storage: {}, recommendations: [] },
})

const run = async (edges = wiring, changes: Partial<LogicRequest> = {}) =>
  (await runLogic(job(edges, undefined, [{ ...order, ...changes }]), host()))[0]!

const all = (call: Call): Call[] => [call, ...call.calls.flatMap(all)]
const find = (call: Call, component: string) =>
  all(call).find((item) => item.component === component)

describe('sending a notification', () => {
  it('answers at once, and gives everything it points to a copy afterwards', async () => {
    const placed = await run()

    expect(placed.error).toBeNull()
    expect(placed.response).toEqual({ status: 202, body: 'taken' })
    const told = find(placed.trace, 'topic')!.calls
    expect(told.map((call) => call.component)).toEqual(['queue', 'second'])
    expect(find(placed.trace, 'mail')!.status).toBe(200)
    expect(find(placed.trace, 'db')!.status).toBe(200)
    for (const id of ['queue', 'worker', 'second', 'mail', 'db']) {
      expect(find(placed.trace, id)!.startMs, id).toBeGreaterThanOrEqual(placed.timeMs)
    }
  })

  it('tells the others when one of them fails', async () => {
    const placed = await run(wiring, { down: ['email-sms'] })

    expect(placed.response!.status).toBe(202)
    expect(find(placed.trace, 'worker')!.status).toBe(503)
    expect(find(placed.trace, 'second')!.status).toBe(200)
  })

  it('answers even when it points to nothing', async () => {
    const placed = await run(wiring.filter(([from]) => from !== 'topic'))

    expect(placed.response!.status).toBe(202)
    expect(placed.error).toBeNull()
  })

  it('needs something to send', async () => {
    const empty = job()
    empty.design.nodes.find((item) => item.id === 'app')!.code =
      `async function handle(req, send) { return send('topic') }`

    const [placed] = await runLogic(empty, host())

    expect(placed!.response!.status).toBe(400)
  })

  it('can’t reach a server in a private subnet, and says to use a queue', async () => {
    const network: NetworkRules = { id: 'vpc', appPrivate: true, nat: 'one', endpoints: false }
    const balanced: [string, string][] = [
      ['users', 'lb'],
      ['lb', 'app'],
      ...wiring.filter(([from]) => from !== 'users'),
    ]
    const built = job(balanced, network, [{ request: order.request, entry: ['load-balancer'] }])
    built.design.nodes.push(node('lb', 'load-balancer'))

    const [placed] = await runLogic(built, host())

    expect(placed!.error!.message).toContain('Put a queue between them')
    // The listener behind a queue asks for its messages, which works.
    expect(find(placed!.trace, 'worker')!.status).toBe(200)
  })
})

describe('the email and SMS provider', () => {
  it.each([
    [`{ op: 'email', to: 'alice', text: 'Hello' }`, 200],
    [`{ op: 'sms', to: 'alice', text: 'Hello' }`, 200],
    [`{ op: 'email' }`, 400],
    [`{ op: 'post', to: 'alice' }`, 400],
  ])('answers %s with %i', async (message, status) => {
    const built = job()
    built.design.nodes.find((item) => item.id === 'worker')!.code =
      `async function handle(message, send) { return send('mail', ${message}) }`

    const [placed] = await runLogic(built, host())

    expect(find(placed!.trace, 'mail')!.status).toBe(status)
  })
})

const project = {
  nodes: design([]).nodes.map((item) => ({ id: item.id, type: item.type, x: 0, y: 0, params: {} })),
  edges: [
    { from: 'topic', to: 'queue' },
    { from: 'topic', to: 'second' },
  ],
} as unknown as Project

describe('the connections of notifications', () => {
  it('may point to many queues and servers', () => {
    expect(connectionProblem(project, 'topic', 'worker')).toBeNull()
  })

  it('may not point to a database', () => {
    expect(connectionProblem(project, 'topic', 'db')).toContain('a Queue or an App server')
  })

  it('gives a server it points to the starting code for messages', () => {
    const scenario = {
      starterCode: { 'app-server': 'requests' },
      consumerCode: 'messages',
      python: { starterCode: {}, consumerCode: '' },
    } as unknown as Scenario
    const server = (id: string) => codeFor({ id, type: 'app-server' }, scenario, project)

    expect(server('second')).toBe('messages')
    expect(server('worker')).toBe('requests')
  })
})

const profileJob = (): ProfileJob => ({
  kind: 'profile',
  seed: 1,
  design: design(wiring),
  requests: [
    {
      name: 'order',
      entry: ['load-balancer'],
      to: 'app',
      samples: [order.request, order.request],
      varies: 'users',
    },
  ],
  data: job().data,
})

const visitOf = (visit: Visit, component: string): Visit | undefined =>
  visit.component === component
    ? visit
    : visit.stages
        .flat()
        .map((child) => visitOf(child, component))
        .find(Boolean)

describe('a profile with notifications', () => {
  it('marks what they hand on as not waited for', async () => {
    const profiles = await runProfile(profileJob(), host())
    const topics = profiles[0]!.variants.flatMap((item) => visitOf(item.root, 'topic') ?? [])

    expect(topics.length).toBeGreaterThan(0)
    expect(topics.every((topic) => topic.push && !topic.later)).toBe(true)
    // Whatever becomes of the listeners, the user got their answer.
    for (const variant of profiles[0]!.variants) {
      expect(variant.ok).toBe(visitOf(variant.root, 'topic')?.rejected === false)
    }
    expect(messageSchema.parse({ type: 'profiled', profiles })).toEqual({
      type: 'profiled',
      profiles,
    })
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

/** Users, through an app and a topic, to a server behind a queue and one told straight away. */
function fanOut(rps: number): LoadInput {
  const slow = visit('second', [[visit('db')]])
  const queued = visit('queue', [[visit('worker', [[visit('mail')]])]], { later: true })
  const topic = visit('topic', [[queued], [slow]], { push: true })

  return {
    seed: 1,
    traffic: { rps, mix: { order: 1 }, durationS: 60, pattern: 'steady' },
    nodes: ['users', 'app', 'topic', 'queue', 'worker', 'second', 'mail', 'db'].map((id) => ({
      id,
      name: id,
    })),
    models: {
      app: pool(100, 10),
      topic: { kind: 'limit', serviceMs: 10, spread: 0, readRps: 30_000, writeRps: 0 },
      queue: { kind: 'queue', concurrency: 1000, serviceMs: 10, spread: 0 },
      worker: pool(100, 10),
      second: pool(10_000, 2000),
      mail: pool(10_000, 1000),
      db: pool(10_000, 1000),
    },
    profiles: [
      {
        name: 'order',
        groups: [],
        error: null,
        variants: [{ decisions: [], root: visit('users', [[visit('app', [[topic]])]]), ok: true }],
      },
    ],
    requests: [{ name: 'order', label: 'Orders', p99Ms: 500 }],
    audience: { videos: 1, users: 1, skew: 0.8 },
    maxErrorRate: 0.001,
    hopMs: 0,
    timeoutMs: 60_000,
  }
}

describe('notifications in the load test', () => {
  it('sends every listener each message, without the user waiting', () => {
    const result = runLoad(fanOut(20))
    const at = (id: string) => result.ticks[50]!.nodes[id]!.arrivals

    expect(result.summary.types.order!.p99Ms).toBeLessThan(50)
    expect(result.summary.types.order!.errorRate).toBe(0)
    for (const id of ['topic', 'queue', 'worker', 'second', 'mail', 'db']) {
      expect(at(id), id).toBeCloseTo(20, 5)
    }
  })

  it('charges for each message sent, and for each copy sent to a server', () => {
    const input = fanOut(20)
    const charge = (what: string, side: 'read' | 'write', usd: number) => ({
      kind: 'request' as const,
      what,
      side,
      tiers: [{ upTo: null, usd }],
      per: 1_000_000,
      units: 1,
      source: null,
      estimate: false,
    })
    input.billing = {
      averageRps: 10,
      natKbPerCall: 4,
      files: [],
      charges: { topic: [charge('Sent', 'read', 0.5), charge('Copies to servers', 'write', 0.6)] },
    }

    const lines = runLoad(input).cost!.lines
    const month = (10 * 730 * 3600) / 1_000_000

    expect(lines.map((line) => line.what)).toEqual(['Sent', 'Copies to servers'])
    expect(lines[0]!.usd).toBeCloseTo(month * 0.5, 6)
    // One of the two listeners is a server. A queue takes its copy free.
    expect(lines[1]!.usd).toBeCloseTo(month * 0.6, 6)
  })
})
