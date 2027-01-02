// Kafka: events are kept in partitions, each box it points to reads all of them
// at its own pace, and can read them again.
import { describe, expect, it } from 'vitest'
import type { ComponentType } from '../../src/catalog/types.ts'
import { setupOf } from '../../src/catalog/setup.ts'
import { connectionProblem } from '../../src/engine/design.ts'
import { runProfile } from '../../src/engine/load/profile.ts'
import { runLoad } from '../../src/engine/load/run.ts'
import type { LoadInput, NodeModel, ProfileJob, Visit } from '../../src/engine/load/types.ts'
import { VirtualClock } from '../../src/engine/logic/clock.ts'
import { buildJob, codeFor, designOf } from '../../src/engine/logic/job.ts'
import { runLogic } from '../../src/engine/logic/run.ts'
import type { Call, LogicJob, LogicRequest, Scenario } from '../../src/engine/logic/types.ts'
import { route, type NetworkRules } from '../../src/engine/network.ts'
import type { Project, ProjectNode } from '../../src/engine/project.ts'
import { lineOf, loadHandler } from '../../src/sandbox/compile.ts'
import { messageSchema } from '../../src/sandbox/messages.ts'

const host = () => ({
  clock: new VirtualClock(),
  nextTurn: () => new Promise<void>((resolve) => setImmediate(resolve)),
  load: loadHandler,
  lineOf,
})

/** Sends what it is told to, and reads back what the readers wrote. */
const front = `async function handle(req, send) {
  if (req.path === '/read') return send('db', { op: 'get', key: req.key })
  const sent = await send('stream', { key: req.key, value: req.value })
  return { status: sent.status, body: sent.body }
}`

/** Notes each event it is given, in the order it was given them. */
const noter = (name: string) => `async function handle(event, send) {
  const had = await send('db', { op: 'get', key: '${name}' })
  const list = had.status === 200 ? had.body : []
  const saved = await send('db', { op: 'put', key: '${name}', value: [...list, event] })
  return { status: saved.status }
}`

const code: Record<string, string> = { app: front, first: noter('first'), second: noter('second') }

const design = (partitions = 3, second = false): LogicJob['design'] => {
  const node = (id: string, type: ComponentType) => ({
    id,
    type,
    code: code[id] ?? '',
    ...(type === 'stream' && { options: { partitions } }),
  })
  return {
    nodes: [
      node('users', 'users'),
      node('app', 'app-server'),
      node('stream', 'stream'),
      node('first', 'app-server'),
      ...(second ? [node('second', 'app-server')] : []),
      node('db', 'database'),
    ],
    edges: [
      ['users', 'app'],
      ['app', 'stream'],
      ['app', 'db'],
      ['stream', 'first'],
      ['first', 'db'],
      ...(second
        ? [
            ['stream', 'second'],
            ['second', 'db'],
          ]
        : []),
    ].map(([from, to]) => ({ from: from!, to: to! })),
  }
}

const send = (value: unknown, key?: string): LogicRequest['request'] => ({
  path: '/send',
  value,
  ...(key !== undefined && { key }),
})
const read = (key = 'first'): LogicRequest['request'] => ({ path: '/read', key })
const one = (request: LogicRequest['request'], extra: Partial<LogicRequest> = {}): LogicRequest => ({
  request,
  entry: ['load-balancer'],
  to: 'app',
  ...extra,
})

const run = (requests: LogicRequest[], partitions = 3, second = false) =>
  runLogic(
    {
      kind: 'tests',
      seed: 1,
      design: design(partitions, second),
      requests,
      data: { database: {}, storage: {}, recommendations: [] },
    },
    host(),
  )

interface Event {
  key: string | null
  value: unknown
  partition: number
  offset: number
}
const noted = (run: { response: { body: unknown } | null }) => run.response!.body as Event[]
const values = (run: { response: { body: unknown } | null }) => noted(run).map((item) => item.value)
const all = (call: Call): Call[] => [call, ...call.calls.flatMap(all)]
const find = (call: Call, component: string) =>
  all(call).find((item) => item.component === component)

describe('sending to Kafka', () => {
  it('answers with where the event went, and hands it on after Users is answered', async () => {
    const [sent, seen] = await run([one(send('a', 'ann')), one(read())])

    expect(sent!.error).toBeNull()
    expect(sent!.response!.status).toBe(202)
    const where = sent!.response!.body as { partition: number; offset: number }
    expect(where.offset).toBe(0)
    expect(find(sent!.trace, 'first')!.startMs).toBeGreaterThanOrEqual(sent!.timeMs)
    expect(noted(seen!)).toEqual([{ key: 'ann', value: 'a', ...where }])
  })

  it('keeps the events of one key in one partition, in order', async () => {
    const results = await run(
      [one(send(1, 'ann')), one(send(2, 'ann')), one(send(3, 'ann')), one(read())],
      6,
    )
    const events = noted(results.at(-1)!)

    expect(new Set(events.map((event) => event.partition)).size).toBe(1)
    expect(events.map((event) => event.offset)).toEqual([0, 1, 2])
    expect(values(results.at(-1)!)).toEqual([1, 2, 3])
  })

  it('spreads events without a key over the partitions', async () => {
    const results = await run([one(send(1)), one(send(2)), one(send(3)), one(read())])

    expect(noted(results.at(-1)!).map((event) => event.partition)).toEqual([0, 1, 2])
    expect(noted(results.at(-1)!)[0]!.key).toBeNull()
  })

  it('needs a value', async () => {
    const empty = await run([one(send(undefined))])

    expect(empty[0]!.response!.status).toBe(400)
  })

  it('gives every box it points to every event', async () => {
    const results = await run([one(send('a')), one(read()), one(read('second'))], 3, true)

    expect(values(results[1]!)).toEqual(['a'])
    expect(values(results[2]!)).toEqual(['a'])
    expect(find(results[0]!.trace, 'stream')!.calls.map((call) => call.component)).toEqual([
      'first',
      'second',
    ])
  })

  it('keeps an event a reader didn’t manage, and everything behind it in that partition', async () => {
    const results = await run([
      one(send(1, 'ann'), { down: ['database'] }),
      one(send(2, 'ann')),
      one(read()),
    ])

    expect(values(results[2]!)).toEqual([1, 2])
  })

  it('goes on to other partitions when one is stuck', async () => {
    const stubborn = `async function handle(event, send) {
  if (event.value === 'bad') return { status: 500 }
  return send('db', { op: 'put', key: 'saw:' + event.value, value: true })
}`
    const job = design()
    job.nodes.find((node) => node.id === 'first')!.code = stubborn
    const results = await runLogic(
      {
        kind: 'tests',
        seed: 1,
        design: job,
        requests: [one(send('bad')), one(send('good')), one(read('saw:good'))],
        data: { database: {}, storage: {}, recommendations: [] },
      },
      host(),
    )

    expect(results[2]!.response).toEqual({ status: 200, body: true })
  })
})

describe('a test with something before it', () => {
  it('starts from fresh components, sends those requests, then the one it checks', async () => {
    const results = await run([
      one(send('old')),
      one(read(), { before: { sent: [send('a'), send('b')] } }),
    ])

    expect(values(results[1]!)).toEqual(['a', 'b'])
  })

  it('lets what waited be read before the request that is checked', async () => {
    const [seen] = await run([
      one(read(), { before: { sent: [send(1, 'ann'), send(2, 'ann')], down: ['database'] } }),
    ])

    expect(seen!.error).toBeNull()
    expect(values(seen!)).toEqual([1, 2])
  })

  /** What was sent while nothing could be saved, and so all read at once. */
  const pileUp = async (key: string | undefined, partitions: number) => {
    const sent = [1, 2, 3, 4].map((value) => send(value, key))
    const [seen] = await run(
      [one(read(), { before: { sent, down: ['database'] } })],
      partitions,
    )
    return values(seen!)
  }

  it('only keeps the order of a pile-up within a partition', async () => {
    for (const partitions of [1, 2, 3, 8]) {
      expect(await pileUp('ann', partitions), `${partitions}`).toEqual([1, 2, 3, 4])
    }
    expect(await pileUp(undefined, 1)).toEqual([1, 2, 3, 4])
    for (const partitions of [2, 3, 4, 12]) {
      expect((await pileUp(undefined, partitions)).at(-1), `${partitions}`).not.toBe(4)
    }
  })

  it('says what the readers did while catching up', async () => {
    const [seen] = await run([
      one(read(), { before: { sent: [send(1, 'ann')], down: ['database'] } }),
    ])

    const did = seen!.caughtUp!.flatMap(all)
    expect(did.filter((call) => call.component === 'first').map((call) => call.status)).toEqual([
      200,
    ])
    expect(find(seen!.trace, 'first')).toBeUndefined()
    expect(messageSchema.parse({ type: 'done', runs: [seen] })).toEqual({
      type: 'done',
      runs: [seen],
    })
  })

  it('catches up with whatever the test has down still down', async () => {
    const [seen] = await run([
      one(read(), {
        down: ['database'],
        before: { sent: [send(1, 'ann')], down: ['database'] },
      }),
    ])

    expect(seen!.caughtUp!.flatMap(all).map((call) => call.status)).toContain(503)
    expect(seen!.response!.status).toBe(503)
  })

  it('can have every reader start again', async () => {
    const [seen] = await run([
      one(read(), { before: { sent: [send('a', 'ann')], replay: true } }),
    ])

    expect(values(seen!)).toEqual(['a', 'a'])
    expect(noted(seen!).map((event) => event.offset)).toEqual([0, 0])
  })

  it('can lose what a store held, and have it built again from the stream', async () => {
    const before = { sent: [send('a', 'ann'), send('b', 'ann')], lost: ['database' as const] }
    const [lost] = await run([one(read(), { before })])
    const [rebuilt] = await run([one(read(), { before: { ...before, replay: true } })])

    expect(lost!.response!.status).toBe(404)
    expect(values(rebuilt!)).toEqual(['a', 'b'])
  })
})

describe('Kafka on the canvas', () => {
  const node = (id: string, type: ComponentType, aws: ProjectNode['params']['aws'] = {}) => ({
    id,
    type,
    x: 0,
    y: 0,
    params: { aws, azure: {} },
  })
  const project = {
    provider: 'aws',
    nodes: [
      node('users', 'users'),
      node('app', 'app-server'),
      node('stream', 'stream', { partitions: 12 }),
      node('worker', 'app-server'),
    ],
    edges: [
      { from: 'users', to: 'app' },
      { from: 'app', to: 'stream' },
      { from: 'stream', to: 'worker' },
    ],
  } as unknown as Project

  it('has one partition until you give it more, and tells the sandbox how many', () => {
    const plain = setupOf(project, node('stream', 'stream'))
    expect(plain.model).toMatchObject({ kind: 'stream', partitions: 1 })

    const scenario = {
      starterCode: {},
      consumerCode: 'read events',
      python: { starterCode: {} },
    } as unknown as Scenario
    const sent = designOf(project, scenario).nodes
    expect(sent.find((item) => item.id === 'stream')!.options).toEqual({ partitions: 12 })
    expect(codeFor(project.nodes[3]!, scenario, project)).toBe('read events')
  })

  it('is paid for by the broker and the disk, whether used or not', () => {
    const { charges } = setupOf(
      project,
      node('stream', 'stream', { brokers: 3, brokerType: 'kafka.m7g.large', diskGb: 100 }),
    )

    expect(charges).toMatchObject([
      { kind: 'hourly', units: 3, usdPerHour: { value: 0.204, estimate: false } },
      { kind: 'storage', gb: 300, usdPerGbMonth: { value: 0.1, estimate: false } },
    ])
  })

  it('can be called from a private server without NAT, and its readers reach it too', () => {
    const network: NetworkRules = { id: 'vpc', appPrivate: true, nat: 'none', endpoints: false }
    const nodes = [
      { id: 'app', type: 'app-server' as const },
      { id: 'stream', type: 'stream' as const },
      { id: 'worker', type: 'app-server' as const },
    ]

    expect(route({ nodes, edges: [], network }, 'app', 'stream')).toEqual({ ok: true })
    expect(route({ nodes, edges: [], network }, 'stream', 'worker')).toEqual({ ok: true })
  })

  it('can be read by several boxes, and only by boxes that run code', () => {
    const more = { ...project, nodes: [...project.nodes, node('other', 'app-server')] }
    const withStore = { ...project, nodes: [...project.nodes, node('db', 'database')] }

    expect(connectionProblem(more, 'stream', 'other')).toBeNull()
    expect(connectionProblem(withStore, 'stream', 'db')).toContain('can only call')
  })

  it('sends a test’s before to the sandbox', () => {
    const scenario = {
      starterCode: {},
      python: { starterCode: {} },
      data: { database: {}, storage: {}, recommendations: [] },
      tests: [one(read(), { before: { sent: [send(1)], replay: true } })],
    } as unknown as Scenario

    expect(buildJob({ ...project, seed: 1 }, scenario).requests[0]!.before).toEqual({
      sent: [send(1)],
      replay: true,
    })
  })
})

describe('profiling a stream', () => {
  const job = (key: string | undefined): ProfileJob => {
    const sample = (value: string): LogicRequest['request'] => send(value, key ?? value)
    return {
      kind: 'profile',
      seed: 1,
      design: design(3, true),
      requests: [
        {
          name: 'send',
          entry: ['load-balancer'],
          to: 'app',
          samples: [sample('ann'), sample('ben')],
          varies: 'users',
        },
      ],
      data: { database: {}, storage: {}, recommendations: [] },
    }
  }
  const streamVisit = async (key: string | undefined) => {
    const profiles = await runProfile(job(key), host())
    expect(messageSchema.parse({ type: 'profiled', profiles })).toEqual({
      type: 'profiled',
      profiles,
    })
    return profiles[0]!.variants[0]!.root.stages[0]![0]!.stages[0]![0]!
  }

  it('lists what each reader does, after the user has their answer', async () => {
    const visit = await streamVisit(undefined)

    expect(visit).toMatchObject({ component: 'stream', later: true })
    expect(visit.stages.map((stage) => stage[0]!.component)).toEqual(['first', 'second'])
    expect(visit.key).toBeUndefined()
  })

  it('notes a key that is the same for everyone', async () => {
    expect((await streamVisit('home')).key).toBe('home')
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

interface Made {
  rps?: number
  partitions?: number
  brokerRps?: number
  key?: string
  /** How long the second reader's database call takes. */
  slowMs?: number
}

/** Users, through an app and a stream, to two readers that each write to a database. */
function input({ rps = 100, partitions = 10, brokerRps = 10_000, key, slowMs }: Made): LoadInput {
  const reader = (id: string, db: string) => [visit(id, [[visit(db)]])]
  const stream = visit(
    'stream',
    [reader('first', 'db'), ...(slowMs ? [reader('second', 'slowDb')] : [])],
    { later: true, ...(key && { key }) },
  )
  return {
    seed: 1,
    traffic: { rps, mix: { click: 1 }, durationS: 60, pattern: 'steady' },
    nodes: ['users', 'app', 'stream', 'first', 'second', 'db', 'slowDb'].map((id) => ({
      id,
      name: id,
    })),
    models: {
      app: pool(10_000, 10),
      stream: { kind: 'stream', partitions, rps: brokerRps, serviceMs: 5, spread: 0 },
      first: pool(10_000, 10),
      second: pool(10_000, 10),
      db: pool(100_000, 30),
      slowDb: pool(100_000, slowMs ?? 30),
    },
    profiles: [
      {
        name: 'click',
        groups: [],
        error: null,
        // Sent, or turned away by the brokers.
        variants: [true, false].map((taken) => ({
          decisions: [{ kind: 'call', component: 'stream', side: 'read', ok: taken }],
          root: visit('users', [
            [visit('app', [[taken ? stream : visit('stream', [], { rejected: true })]])],
          ]),
          ok: taken,
        })),
      },
    ],
    requests: [{ name: 'click', label: 'Clicks', p99Ms: 500 }],
    audience: { videos: 1, users: 1, skew: 0.8 },
    maxErrorRate: 0.001,
    hopMs: 0,
    timeoutMs: 60_000,
  }
}

describe('a stream under load', () => {
  // Each event takes a reader 40 ms, so each partition gets through 25 a second.

  it('falls behind with too few partitions, without users waiting', () => {
    const result = runLoad(input({ partitions: 2 }))
    const last = result.ticks.at(-1)!.nodes.stream!

    expect(result.summary.types.click!.p99Ms).toBeLessThan(50)
    expect(result.summary.types.click!.errorRate).toBe(0)
    expect(result.queues).toMatchObject([{ component: 'stream', reader: 'first' }])
    // 50 a second leave, of the 100 that arrive.
    expect(last.queue).toBeGreaterThan(2_500)
    expect(last.oldestS).toBeGreaterThan(20)
    expect(result.bottleneck.component).toBe('stream')
    expect(result.bottleneck.text).toContain('partitions')
  })

  it('keeps up with enough partitions', () => {
    const result = runLoad(input({ partitions: 10 }))

    expect(result.queues[0]).toMatchObject({ left: 0, oldestS: 0 })
    expect(result.ticks[50]!.nodes.first!.arrivals).toBeCloseTo(100, 5)
    expect(result.ticks[50]!.nodes.db!.arrivals).toBeCloseTo(100, 5)
  })

  it('uses one partition only when every event has the same key', () => {
    const result = runLoad(input({ partitions: 10, key: 'home' }))

    expect(result.queues[0]!.oldestS).toBeGreaterThan(20)
    expect(result.ticks[50]!.nodes.first!.arrivals).toBeCloseTo(25, 5)
    expect(result.bottleneck.text).toContain('same key')
  })

  it('lets each reader go at its own pace', () => {
    const result = runLoad(input({ partitions: 10, slowMs: 500 }))
    const [first, second] = result.queues

    expect(first).toMatchObject({ reader: 'first', left: 0 })
    expect(second!.reader).toBe('second')
    expect(second!.oldestS).toBeGreaterThan(20)
    expect(result.ticks[50]!.nodes.first!.arrivals).toBeCloseTo(100, 5)
  })

  it('turns away what its brokers can’t take, and the user sees that', () => {
    const result = runLoad(input({ brokerRps: 60 }))

    expect(result.summary.types.click!.errorRate).toBeCloseTo(0.4, 1)
    expect(result.ticks[50]!.nodes.stream!.rejected).toBeCloseTo(40, 5)
    expect(result.ticks[50]!.nodes.first!.arrivals).toBeCloseTo(60, 5)
    expect(result.bottleneck.text).toContain('stream is overloaded')
  })
})
