// WebSocket: a connection stays open, so a server can send to a user who
// didn't just ask for anything. And lists in a database, for who is online.
import { describe, expect, it } from 'vitest'
import { setupOf } from '../../src/catalog/setup.ts'
import { sideOf, type ComponentType } from '../../src/catalog/types.ts'
import { monthlyCost } from '../../src/engine/cost/cost.ts'
import { connectionProblem } from '../../src/engine/design.ts'
import { runProfile } from '../../src/engine/load/profile.ts'
import { runLoad } from '../../src/engine/load/run.ts'
import type { LoadInput, NodeModel, ProfileJob, Visit } from '../../src/engine/load/types.ts'
import { createBuiltIn } from '../../src/engine/logic/builtins.ts'
import { VirtualClock } from '../../src/engine/logic/clock.ts'
import { runLogic } from '../../src/engine/logic/run.ts'
import type { Call, LogicJob, LogicRequest } from '../../src/engine/logic/types.ts'
import { route, type NetworkRules } from '../../src/engine/network.ts'
import type { Project, ProjectNode } from '../../src/engine/project.ts'
import { judgedProject } from '../../src/engine/stars.ts'
import { lineOf, loadHandler } from '../../src/sandbox/compile.ts'
import { messageSchema } from '../../src/sandbox/messages.ts'
import { streaming } from '../../src/scenarios/streaming/index.ts'

const host = () => ({
  clock: new VirtualClock(),
  nextTurn: () => new Promise<void>((resolve) => setImmediate(resolve)),
  load: loadHandler,
  lineOf,
})

const front = `let seen = 0

async function handle(req, send) {
  const push = (to, data) => send('socket', { to, data })
  if (req.path === '/connect') {
    const early = await push(req.connection, 'early')
    await send('db', { op: 'put', key: 'early', value: early.status })
    return { status: req.refuse ? 403 : 200 }
  }
  if (req.path === '/push') return { status: 200, body: (await push(req.to, req.data)).status }
  if (req.path === '/read') return send('db', { op: 'get', key: req.key })
  if (req.path === '/count') return { status: 200, body: ++seen }
  if (req.path === '/later') return send('queue', { to: req.to })
  return { status: 200 }
}`

const worker = `async function handle(message, send) {
  const sent = await send('socket', { to: message.to, data: 'from the queue' })
  return { status: sent.status === 200 ? 200 : 503 }
}`

const code: Record<string, string> = { app: front, worker }

const design = (): LogicJob['design'] => {
  const node = (id: string, type: ComponentType) => ({ id, type, code: code[id] ?? '' })
  return {
    nodes: [
      node('users', 'users'),
      node('socket', 'websocket'),
      node('app', 'app-server'),
      node('db', 'database'),
      node('queue', 'queue'),
      node('worker', 'app-server'),
    ],
    edges: [
      ['users', 'socket'],
      ['socket', 'app'],
      ['app', 'socket'],
      ['app', 'db'],
      ['app', 'queue'],
      ['queue', 'worker'],
      ['worker', 'socket'],
    ].map(([from, to]) => ({ from: from!, to: to! })),
  }
}

const connect = (connection: string, extra = {}): LogicRequest['request'] => ({
  path: '/connect',
  connection,
  ...extra,
})
const disconnect = (connection: string) => ({ path: '/disconnect', connection })
const push = (to?: string, data: unknown = 'hi') => ({ path: '/push', connection: 'x', to, data })
const ask = (path: string, extra = {}) => ({ path, connection: 'x', ...extra })

const one = (
  request: LogicRequest['request'],
  extra: Partial<LogicRequest> = {},
): LogicRequest => ({ request, entry: ['websocket'], ...extra })

const run = (requests: LogicRequest[]) =>
  runLogic(
    {
      kind: 'tests',
      seed: 1,
      design: design(),
      requests,
      data: { database: {}, storage: {}, recommendations: [] },
    },
    host(),
  )

const all = (call: Call): Call[] => [call, ...call.calls.flatMap(all)]

describe('a WebSocket', () => {
  it('opens a connection once /connect is answered, and sends to it', async () => {
    const [seen] = await run([one(push('ann-1'), { before: { sent: [connect('ann-1')] } })])

    expect(seen!.response!.body).toBe(200)
    expect(seen!.pushed).toEqual([{ to: 'ann-1', data: 'hi', status: 200 }])
    expect(all(seen!.trace).map((call) => call.component)).toEqual([
      'users',
      'socket',
      'app',
      'socket',
    ])
    expect(messageSchema.parse({ type: 'done', runs: [seen] })).toEqual({
      type: 'done',
      runs: [seen],
    })
  })

  it('can’t be sent to while /connect is still being answered', async () => {
    const [seen] = await run([one(ask('/read', { key: 'early' }), { before: { sent: [connect('ann-1')] } })])

    expect(seen!.response!.body).toBe(410)
  })

  it('opens nothing when the connection is refused', async () => {
    const [seen] = await run([
      one(push('ann-1'), { before: { sent: [connect('ann-1', { refuse: true })] } }),
    ])

    expect(seen!.response!.body).toBe(410)
  })

  it('is closed by /disconnect', async () => {
    const [seen] = await run([
      one(push('ann-1'), { before: { sent: [connect('ann-1'), disconnect('ann-1')] } }),
    ])

    expect(seen!.response!.body).toBe(410)
  })

  it('can die without a word, and only sending to it tells', async () => {
    const [seen] = await run([
      one(push('ann-1'), { before: { sent: [connect('ann-1'), { dies: 'ann-1' }] } }),
    ])

    expect(seen!.response!.body).toBe(410)
    expect(seen!.pushed).toEqual([{ to: 'ann-1', data: 'hi', status: 410 }])
  })

  it('says what it understands, and knows nothing of a connection never made', async () => {
    const [unsaid, unknown] = await run([one(push(undefined)), one(push('zed-9'))])

    expect(unsaid!.response!.body).toBe(400)
    expect(unknown!.response!.body).toBe(410)
  })

  it('answers 503 when it is unavailable', async () => {
    const [seen] = await run([one(ask('/count'), { down: ['websocket'] })])

    expect(seen!.response!.status).toBe(503)
  })

  it('shows what a consumer sent after the user had their answer', async () => {
    const [seen] = await run([
      one(ask('/later', { to: 'ann-1' }), { before: { sent: [connect('ann-1')] } }),
    ])

    expect(seen!.response!.status).toBe(202)
    expect(seen!.pushed).toEqual([{ to: 'ann-1', data: 'from the queue', status: 200 }])
  })

  it('is reached from Users, and says so when it isn’t', async () => {
    const job = design()
    job.edges = job.edges.filter((edge) => edge.from !== 'users')
    const [seen] = await runLogic(
      {
        kind: 'tests',
        seed: 1,
        design: job,
        requests: [one(ask('/count'))],
        data: { database: {}, storage: {}, recommendations: [] },
      },
      host(),
    )

    expect(seen!.error!.message).toContain('a WebSocket')
  })
})

describe('requests on servers of their own', () => {
  const sent = [ask('/count'), ask('/count')]

  it('keeps memory between requests, unless they are kept apart', async () => {
    const [together, apart] = await run([
      one(ask('/count'), { before: { sent } }),
      one(ask('/count'), { before: { sent }, apart: true }),
    ])

    expect(together!.response!.body).toBe(3)
    expect(apart!.response!.body).toBe(1)
  })

  it('shares the stores and the open connections', async () => {
    const [seen] = await run([
      one(push('ann-1'), { before: { sent: [connect('ann-1')] }, apart: true }),
    ])

    expect(seen!.response!.body).toBe(200)
  })

  it('can send some at the same moment, each to a server of its own', async () => {
    const together = { together: [connect('ann-1'), connect('ben-1')] }
    const [first, second, counted] = await run([
      one(push('ann-1'), { before: { sent: [together] } }),
      one(push('ben-1'), { before: { sent: [together] } }),
      one(ask('/count'), { before: { sent: [{ together: sent }] } }),
    ])

    expect(first!.response!.body).toBe(200)
    expect(second!.response!.body).toBe(200)
    expect(counted!.response!.body).toBe(1)
  })
})

describe('a list in a database', () => {
  const data = { database: { name: { first: 'ann' } }, storage: {}, recommendations: [] }
  const store = () => createBuiltIn('database', data)

  it('is made by the first item, and keeps them in order', () => {
    const db = store()
    db({ op: 'addItem', key: 'online', item: 'a' }, 0)
    db({ op: 'addItem', key: 'online', item: { from: 'ben' } }, 0)

    expect(db({ op: 'get', key: 'online' }, 0).body).toEqual(['a', { from: 'ben' }])
  })

  it('takes out every item that is the same', () => {
    const db = store()
    for (const item of ['a', 'b', 'a']) db({ op: 'addItem', key: 'online', item }, 0)

    expect(db({ op: 'removeItem', key: 'online', item: 'a' }, 0)).toEqual({
      status: 200,
      body: ['b'],
    })
    expect(db({ op: 'removeItem', key: 'nothing', item: 'a' }, 0)).toEqual({
      status: 200,
      body: [],
    })
  })

  it('refuses a key that holds something else, or no item', () => {
    const db = store()

    expect(db({ op: 'addItem', key: 'name', item: 'a' }, 0).status).toBe(400)
    expect(db({ op: 'addItem', key: 'online' }, 0).status).toBe(400)
  })

  it('counts as a write', () => {
    expect(sideOf('database', 'addItem')).toBe('write')
    expect(sideOf('database', 'removeItem')).toBe('write')
  })
})

describe('a WebSocket on the canvas', () => {
  const node = (id: string, type: ComponentType, aws: ProjectNode['params']['aws'] = {}) => ({
    id,
    type,
    x: 0,
    y: 0,
    params: { aws, azure: {} },
  })
  const project = (edges: string[][]) =>
    ({
      provider: 'aws',
      nodes: [
        node('users', 'users'),
        node('socket', 'websocket'),
        node('lb', 'load-balancer'),
        node('app', 'app-server'),
        node('other', 'app-server'),
        node('db', 'database'),
      ],
      edges: edges.map(([from, to]) => ({ from: from!, to: to! })),
    }) as unknown as Project
  const wired = project([
    ['users', 'socket'],
    ['socket', 'lb'],
    ['lb', 'app'],
  ])

  it('is where Users connects, and what a server sends through', () => {
    expect(connectionProblem(project([]), 'users', 'socket')).toBeNull()
    expect(connectionProblem(wired, 'app', 'socket')).toBeNull()
    expect(connectionProblem(wired, 'other', 'socket')).toBeNull()
  })

  it('hands everything to one box, which runs or spreads the work', () => {
    expect(connectionProblem(project([]), 'socket', 'app')).toBeNull()
    expect(connectionProblem(wired, 'socket', 'app')).toContain('already')
    expect(connectionProblem(project([]), 'socket', 'db')).toContain('can only call')
    expect(connectionProblem(wired, 'lb', 'socket')).toContain('can only call')
  })

  it('doesn’t count sending back as a loop, though other loops still are', () => {
    const back = project([
      ['users', 'socket'],
      ['socket', 'app'],
      ['app', 'socket'],
      ['app', 'other'],
    ])

    expect(connectionProblem(back, 'other', 'app')).toContain('loop')
    expect(connectionProblem(back, 'other', 'socket')).toBeNull()
  })

  it('is outside the network, so a private server needs NAT to send', () => {
    const nodes = [
      { id: 'socket', type: 'websocket' as const },
      { id: 'app', type: 'app-server' as const },
    ]
    const network: NetworkRules = { id: 'vpc', appPrivate: true, nat: 'none', endpoints: false }

    expect(route({ nodes, edges: [], network }, 'app', 'socket').ok).toBe(false)
    expect(route({ nodes, edges: [], network: { ...network, nat: 'one' } }, 'app', 'socket')).toEqual(
      { ok: true, via: 'vpc' },
    )
  })

  it('has AWS’s limit on how much it takes', () => {
    const { model } = setupOf(wired, node('socket', 'websocket'))

    expect(model).toMatchObject({ kind: 'limit', readRps: 10_000 })
  })

  it('is paid for by the message and by each minute someone stays connected', () => {
    const { charges } = setupOf(wired, node('socket', 'websocket', { connections: 10_000 }))
    const cost = (readsPerS: number) =>
      monthlyCost([
        {
          component: 'socket',
          name: 'socket',
          charges,
          usage: { readsPerS, writesPerS: 0, toUsersKbPerS: 0, throughKbPerS: 0 },
        },
      ])

    // 10,000 people for 730 hours, at $0.25 a million minutes.
    expect(cost(0).totalUsd).toBeCloseTo(109.5)
    // 2.628 billion messages: $1 a million for the first billion, $0.80 after.
    expect(cost(1000).totalUsd).toBeCloseTo(109.5 + 1000 + 1628 * 0.8)
  })

  it('is judged with the usual crowd and the usual limit', () => {
    const dialled = {
      ...streaming.createProject(),
      nodes: [node('socket', 'websocket', { connections: 1, rateLimit: 1_000_000 })],
    }

    expect(judgedProject(dialled, streaming).nodes[0]!.params.aws).toEqual({})
  })
})

/** Says who is online, and sends to all of them, at once or one by one. */
const chat = (atOnce: boolean) => `async function handle(req, send) {
  if (req.path === '/connect') {
    await send('db', { op: 'addItem', key: 'online:' + req.room, item: req.connection })
    return { status: 200 }
  }
  const online = (await send('db', { op: 'get', key: 'online:' + req.room })).body ?? []
  ${
    atOnce
      ? `await Promise.all(online.map((to) => send('socket', { to, data: req.text })))`
      : `for (const to of online) await send('socket', { to, data: req.text })`
  }
  return { status: 200 }
}`

describe('profiling a chat', () => {
  const job = (atOnce: boolean): ProfileJob => {
    const members = (room: string) =>
      [1, 2, 3].map((n) => ({ path: '/connect', room, connection: `${room}-${n}` }))
    const sample = (room: string) => ({ path: '/send', room, connection: `${room}-1`, text: 'hi' })
    const built = design()
    built.nodes = built.nodes.map((item) =>
      item.id === 'app' ? { ...item, code: chat(atOnce) } : item,
    )
    return {
      kind: 'profile',
      seed: 1,
      design: built,
      requests: [
        {
          name: 'send',
          entry: ['websocket'],
          before: [members('team'), members('crew')],
          samples: [sample('team'), sample('crew')],
          varies: 'users',
        },
      ],
      data: { database: {}, storage: {}, recommendations: [] },
    }
  }
  const profiled = async (atOnce: boolean) => {
    const profiles = await runProfile(job(atOnce), host())
    expect(messageSchema.parse({ type: 'profiled', profiles })).toEqual({
      type: 'profiled',
      profiles,
    })
    return profiles[0]!
  }
  /** What the server does on the path where everything works. */
  const serverStages = async (atOnce: boolean) => {
    const { variants } = await profiled(atOnce)
    const server = variants[0]!.root.stages[0]![0]!.stages[0]![0]!
    return server.stages.map((stage) => stage.map((visit) => visit.component))
  }

  it('connects people first, so that a message has someone to go to', async () => {
    expect(await serverStages(true)).toEqual([['db'], ['socket', 'socket', 'socket']])
    expect(await serverStages(false)).toEqual([['db'], ['socket'], ['socket'], ['socket']])
  })

  it('counts a message that can’t be sent as a failure, decided once for all', async () => {
    const { variants } = await profiled(true)
    const sends = variants[0]!.decisions.filter((made) => made.kind === 'call')
    // In through the WebSocket, the server, the list, and out again.
    expect(sends).toHaveLength(4)
    expect(variants).toHaveLength(5)

    const turnedAway = variants.filter((variant) =>
      variant.decisions.some((made, i) => i === 3 && made.kind === 'call' && !made.ok),
    )
    expect(turnedAway).toHaveLength(1)
    expect(turnedAway[0]!.ok).toBe(false)
    expect(variants[0]!.ok).toBe(true)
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

/** A message in, and one out to each of 19 others. */
function input(rps: number, atOnce = true): LoadInput {
  const out = Array.from({ length: 19 }, () => visit('socket'))
  const path = (inbound: boolean, outbound: boolean): Visit =>
    visit('users', [
      [
        inbound
          ? visit('socket', [
              [
                visit(
                  'app',
                  atOnce
                    ? [out.map((item) => ({ ...item, rejected: !outbound }))]
                    : out.map((item) => [{ ...item, rejected: !outbound }]),
                ),
              ],
            ])
          : visit('socket', [], { rejected: true }),
      ],
    ])
  const call = (ok: boolean) => ({
    kind: 'call' as const,
    component: 'socket',
    side: 'read' as const,
    ok,
  })
  return {
    seed: 1,
    traffic: { rps, mix: { send: 1 }, durationS: 30, pattern: 'steady' },
    nodes: ['users', 'socket', 'app'].map((id) => ({ id, name: id })),
    models: {
      socket: { kind: 'limit', readRps: 10_000, writeRps: 0, serviceMs: 5, spread: 0 },
      app: pool(100_000, 10),
    },
    profiles: [
      {
        name: 'send',
        groups: [],
        error: null,
        variants: [
          { decisions: [call(true), call(true)], root: path(true, true), ok: true },
          { decisions: [call(true), call(false)], root: path(true, false), ok: false },
          { decisions: [call(false)], root: path(false, false), ok: false },
        ],
      },
    ],
    requests: [
      { name: 'send', label: 'Send', p99Ms: 100, responseKb: 1 },
    ],
    audience: { videos: 1, users: 100, skew: 0.8 },
    maxErrorRate: 0.001,
    hopMs: 1,
    timeoutMs: 10_000,
  }
}

describe('load on a WebSocket', () => {
  it('counts what goes out to users as well as what comes in', () => {
    const { ticks, summary } = runLoad(input(200))

    expect(ticks.at(-1)!.nodes.socket!.arrivals).toBeCloseTo(200 * 20)
    expect(summary.errorRate).toBe(0)
  })

  it('turns messages away past its limit, and the sends fail', () => {
    const { ticks, summary } = runLoad(input(1000))

    // What is refused coming in sends nothing out, so it settles near 4,300.
    expect(ticks.at(-1)!.nodes.socket!.rejected).toBeGreaterThan(4000)
    expect(summary.errorRate).toBeGreaterThan(0.5)
  })

  it('is far slower sending one at a time than all at once', () => {
    const atOnce = runLoad(input(200, true)).summary.p99Ms!
    const inTurn = runLoad(input(200, false)).summary.p99Ms!

    expect(atOnce).toBeLessThan(40)
    expect(inTurn).toBeGreaterThan(120)
  })
})
