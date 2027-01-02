// A DSA component on the infra canvas: code inside the server that calls it.
import { describe, expect, it } from 'vitest'
import type { ComponentType } from '../../src/catalog/types.ts'
import { newBlock } from '../../src/dsa/engine/blocks.ts'
import { example } from '../../src/dsa/engine/examples.ts'
import type { Block, BlockKind, DsaComponent } from '../../src/dsa/engine/types.ts'
import { addNode, connectionProblem, displayName } from '../../src/engine/design.ts'
import { buildLoadInput, buildProfileJob } from '../../src/engine/load/job.ts'
import { runProfile } from '../../src/engine/load/profile.ts'
import { runLoad } from '../../src/engine/load/run.ts'
import { VirtualClock } from '../../src/engine/logic/clock.ts'
import { buildJob } from '../../src/engine/logic/job.ts'
import { runLogic } from '../../src/engine/logic/run.ts'
import type { LogicRequest } from '../../src/engine/logic/types.ts'
import { route } from '../../src/engine/network.ts'
import { parseProject, type Project } from '../../src/engine/project.ts'
import { lineOf, loadBlock, loadHandler } from '../../src/sandbox/compile.ts'
import { messageSchema } from '../../src/sandbox/messages.ts'
import { blankScenario, createBlankProject } from '../../src/scenarios/blank/index.ts'

const host = () => ({
  clock: new VirtualClock(),
  nextTurn: () => new Promise<void>((resolve) => setImmediate(resolve)),
  load: loadHandler,
  loadBlock,
  lineOf,
})

const block = (id: string, kind: BlockKind, over: Partial<Block> = {}): Block => ({
  ...newBlock(id, kind, { x: 0, y: 0 }),
  ...over,
})

const twoSum: DsaComponent = { ...example('twosum'), name: 'Two sum' }

const component = (name: string, code: string): DsaComponent => ({
  name,
  blocks: [
    block('input', 'input'),
    block('code', 'code', { code, setting: '' }),
    block('output', 'output'),
    block('map', 'map', { code: '' }),
  ],
  wires: [
    { from: 'input', to: 'code' },
    { from: 'code', to: 'output' },
    { from: 'code', to: 'map', uses: true },
  ],
})

/** Passes on only what it has not had before. */
const seen = component('Seen before', 'if (map.has(i)) return\nmap.set(i, true)\nreturn i')

const asks = (message: string) => `async function handle(req, send) {
  const found = await send('algo', ${message})
  return { status: found.status, body: found.body }
}`

const twice = `async function handle(req, send) {
  const first = await send('algo', [1])
  const second = await send('algo', [1])
  return { status: 200, body: [first.body, second.body] }
}`

interface Design {
  /** The app server's code. */
  code?: string
  algorithm?: DsaComponent
  /** The box's settings. */
  box?: Record<string, unknown>
  network?: Record<string, unknown>
}

/** Users → API gateway → App server → the component. */
function design({ code, algorithm = twoSum, box = {}, network }: Design = {}): Project {
  let project: Project = {
    ...createBlankProject(),
    requests: [{ name: 'ask', path: '/ask', varies: 'nothing', body: '', p99Ms: 500, expect: 200 }],
    traffic: { rps: 100, mix: { ask: 1 }, durationS: 60, pattern: 'steady', averageRps: 5 },
  }
  const add = (type: ComponentType, own?: string, aws?: Record<string, unknown>) => {
    const added = addNode(project, type, { x: 0, y: 0 }, aws)
    project = {
      ...added.project,
      nodes: added.project.nodes.map((node) =>
        node.id === added.id && own ? { ...node, code: own } : node,
      ),
    }
    return added.id
  }
  const api = add('api-gateway', `async function handle(req, send) { return send('app', req) }`)
  const app = add('app-server', code ?? asks('[2, 7, 11, 15]'))
  const added = addNode(project, 'algorithm', { x: 0, y: 0 }, box, algorithm)
  project = added.project
  if (network) add('virtual-network', undefined, network)
  const edges: [string, string][] = [
    ['users', api],
    [api, app],
    [app, added.id],
  ]
  return { ...project, edges: edges.map(([from, to]) => ({ from, to })) }
}

async function test(project: Project) {
  const [first] = await runLogic(buildJob(project, blankScenario(project)), host())
  return first!
}

const ask: LogicRequest = { request: { path: '/ask' }, entry: ['api-gateway'] }

async function runs(project: Project, requests: Partial<LogicRequest>[]) {
  const job = buildJob(project, blankScenario(project))
  const all = requests.map((request) => ({ ...ask, ...request }))
  return runLogic({ ...job, requests: all }, host())
}

const bodies = async (project: Project, requests: Partial<LogicRequest>[]) =>
  (await runs(project, requests)).map((run) => run.response!.body)

describe('a DSA component in a test run', () => {
  it('puts the list sent into Input, and answers with what reached Output', async () => {
    const run = await test(design())

    expect(run.error).toBeNull()
    expect(run.response).toEqual({ status: 200, body: [2, 7] })
    const call = run.trace.calls[0]!.calls[0]!.calls[0]!
    expect(call).toMatchObject({ component: 'algo', type: 'algorithm', status: 200 })
  })

  it('takes one value as a list of one, and nothing that is not a value', async () => {
    const one = await test(design({ algorithm: seen, code: asks('7') }))
    const other = await test(design({ algorithm: seen, code: asks('{ a: 1 }') }))

    expect(one.response).toEqual({ status: 200, body: [7] })
    expect(other.response!.status).toBe(400)
  })

  it('starts empty for every call', async () => {
    expect((await test(design({ algorithm: seen, code: twice }))).response!.body).toEqual([
      [1],
      [1],
    ])
  })

  it('remembers from one call to the next when it keeps its data', async () => {
    const project = design({ algorithm: seen, code: twice, box: { keeps: true } })

    expect(await bodies(project, [{}, {}])).toEqual([
      [[1], []],
      [[], []],
    ])
  })

  it('keeps its data on each server apart, and loses it with a restart', async () => {
    const project = design({ algorithm: seen, code: asks('[1]'), box: { keeps: true } })
    const [first, both, after] = await runs(project, [
      {},
      { together: [{ path: '/ask' }] },
      { restarted: ['app-server'] },
    ])

    expect(first!.response!.body).toEqual([1])
    // The two arrive at once, each at a server of its own.
    expect(both!.response!.body).toEqual([1])
    expect(both!.others![0]!.response!.body).toEqual([1])
    expect(after!.response!.body).toEqual([1])
  })

  it('names the block when its code is wrong', async () => {
    const run = await test(design({ algorithm: component('Broken', 'return missing + i') }))

    expect(run.response!.status).toBe(500)
    expect(run.error).toMatchObject({ component: 'algo', line: null })
    expect(run.error!.message).toMatch(/^Code, line 1: ReferenceError: missing is not defined/)
  })

  it('is stopped when it would go round for ever', async () => {
    const round: DsaComponent = {
      name: 'Round',
      blocks: [
        block('input', 'input'),
        block('code', 'code', { setting: '' }),
        block('o', 'output'),
      ],
      wires: [
        { from: 'input', to: 'code' },
        { from: 'code', to: 'code' },
      ],
    }
    const run = await test(design({ algorithm: round }))

    expect(run.error!.message).toMatch(/did not stop/)
  })

  it('says when it has no Input or no Output', async () => {
    const empty = { name: 'Empty', blocks: [], wires: [] }
    const run = await test(design({ algorithm: empty }))

    expect(run.error!.message).toMatch(/needs an Input and an Output/)
  })
})

describe('a DSA component on the canvas', () => {
  it('goes by its name', () => {
    const algo = design().nodes.find((node) => node.id === 'algo')!

    expect(displayName(algo)).toBe('Two sum')
  })

  it('can only be called by code', () => {
    const { project, id } = addNode(design(), 'rate-limiter', { x: 0, y: 0 })

    expect(connectionProblem(project, id, 'algo')).toMatch(/Only code can call Two sum/)
    expect(connectionProblem(project, 'algo', id)).toMatch(/only answers requests/)
  })

  it('needs no way out of a private subnet', () => {
    const project = design({ network: { appSubnet: 'private', nat: 'none', endpoints: false } })
    const job = buildJob(project, blankScenario(project))

    expect(route(job.design, 'app', 'algo')).toEqual({ ok: true })
  })

  it('is saved with the design, and refused without its algorithm', () => {
    const saved = JSON.parse(JSON.stringify(design())) as Project
    const result = parseProject(saved)

    expect(result.ok && result.project.nodes.find((n) => n.id === 'algo')!.algorithm).toEqual(
      twoSum,
    )
    delete saved.nodes.find((node) => node.id === 'algo')!.algorithm
    expect(parseProject(saved)).toMatchObject({ ok: false })
  })
})

describe('a DSA component in a load run', () => {
  async function load(project: Project) {
    const scenario = blankScenario(project)
    const profiles = await runProfile(buildProfileJob(project, scenario), host())
    return runLoad(buildLoadInput(project, scenario, profiles))
  }

  /** Looks through everything it has had for each new value. */
  const slow = component(
    'Slow seen before',
    'for (const old of map.keys()) if (old === i) return\nmap.set(i, true)\nreturn i',
  )
  const serverOf = (result: Awaited<ReturnType<typeof load>>) => result.summary.nodes.app!

  it('takes time in the server that calls it, by the items a call is said to have', async () => {
    const few = await load(design({ box: { items: 10 } }))
    const many = await load(design({ box: { items: 1000 } }))

    expect(many.summary.p99Ms!).toBeGreaterThan(few.summary.p99Ms! + 2)
    expect(serverOf(many).peakUtilisation).toBeGreaterThan(serverOf(few).peakUtilisation)
    expect(many.work).toEqual([
      expect.objectContaining({ component: 'algo', caller: 'app', items: 1000 }),
    ])
    // Two sum looks each value up once: a few steps each, at 1 µs a step.
    const { steps, ms } = many.work![0]!
    expect(steps).toBeGreaterThan(2000)
    expect(steps).toBeLessThan(10_000)
    expect(ms).toBeCloseTo(steps / 1000)
    // It is still not a box of its own: nothing to be busy, and nothing to pay.
    expect(many.summary.nodes.algo).toBeUndefined()
    expect(many.cost!.totalUsd).toBeCloseTo(few.cost!.totalUsd)
    expect(many.availability).toEqual(few.availability)
  })

  it('overloads the server when the algorithm grows with the square', async () => {
    const quick = await load(design({ algorithm: seen }))
    const result = await load(design({ algorithm: slow }))

    expect(quick.summary.errorRate).toBe(0)
    expect(result.work![0]!.steps).toBeGreaterThan(100_000)
    expect(serverOf(result).peakUtilisation).toBeGreaterThan(1)
    expect(result.summary.errorRate).toBeGreaterThan(0.5)
    expect(result.bottleneck.component).toBe('app')
  })

  it('counts two calls in one request twice', async () => {
    const once = await load(design({ code: asks('[1]') }))
    const both = await load(design({ code: twice }))
    const busy = (result: typeof once) => serverOf(result).peakUtilisation

    expect(busy(both)).toBeGreaterThan(busy(once) * 1.3)
    expect(both.work).toHaveLength(1)
  })

  it('has more servers started for it by Auto Scaling, and a bill to match', async () => {
    const scaling = (items: number) => {
      const project = design({ algorithm: slow, box: { items } })
      project.nodes.find((node) => node.id === 'app')!.params.aws = { maxInstances: 20 }
      // The bill goes by the average, which is small on a blank canvas.
      return { ...project, traffic: { ...project.traffic, averageRps: 100 } }
    }
    const few = await load(scaling(10))
    const many = await load(scaling(1000))

    expect(many.cost!.totalUsd).toBeGreaterThan(few.cost!.totalUsd * 2)
    expect(many.events.some((event) => /Auto Scaling is starting/.test(event.text))).toBe(true)
  })

  it('keeps the steps through the filter on what the sandbox sends back', async () => {
    const project = design()
    const profiles = await runProfile(buildProfileJob(project, blankScenario(project)), host())

    expect(JSON.stringify(profiles)).toContain('"work"')
    expect(messageSchema.parse({ type: 'profiled', profiles })).toEqual({
      type: 'profiled',
      profiles,
    })
  })

  it('counts nothing for a call the component turned down', async () => {
    const result = await load(design({ code: asks('{ not: "a list" }') }))

    expect(result.work).toBeUndefined()
  })

  it('says so when the algorithm fails on as many items as that', async () => {
    const fails = component('Small only', 'if (i > 20) missing()\nreturn i')
    const result = await load(design({ algorithm: fails, code: asks('[1]') }))

    expect(result.errors).toEqual([
      expect.objectContaining({ component: 'algo', message: expect.stringMatching(/1,000 items/) }),
    ])
  })
})
