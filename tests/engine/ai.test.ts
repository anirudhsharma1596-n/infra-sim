// The AI boxes: what the scripted models answer, what limits them, and that the
// example agent on the blank canvas works from end to end.
import { describe, expect, it } from 'vitest'
import { setupOf } from '../../src/catalog/setup.ts'
import { sideOf, type ComponentType } from '../../src/catalog/types.ts'
import { buildLoadInput, buildProfileJob } from '../../src/engine/load/job.ts'
import { runProfile } from '../../src/engine/load/profile.ts'
import { runLoad } from '../../src/engine/load/run.ts'
import type { LoadInput, NodeModel, Variant, Visit } from '../../src/engine/load/types.ts'
import { createBuiltIn } from '../../src/engine/logic/builtins.ts'
import { VirtualClock } from '../../src/engine/logic/clock.ts'
import { buildJob } from '../../src/engine/logic/job.ts'
import { judge } from '../../src/engine/logic/judge.ts'
import { describePath } from '../../src/engine/logic/path.ts'
import { runLogic } from '../../src/engine/logic/run.ts'
import type { ScenarioData } from '../../src/engine/logic/types.ts'
import { route } from '../../src/engine/network.ts'
import { parseProject, type Project } from '../../src/engine/project.ts'
import { lineOf, loadHandler } from '../../src/sandbox/compile.ts'
import { messageSchema } from '../../src/sandbox/messages.ts'
import { createBlankProject, parseRecords } from '../../src/scenarios/blank/index.ts'
import { exampleProject } from '../../src/scenarios/blank/example.ts'
import { scenarioOf } from '../../src/scenarios/index.ts'

const host = () => ({
  clock: new VirtualClock(),
  nextTurn: () => new Promise<void>((resolve) => setImmediate(resolve)),
  load: loadHandler,
  lineOf,
})

const data: ScenarioData = { database: {}, storage: {}, recommendations: [] }

const ask = (type: ComponentType, message: unknown, options = {}) =>
  createBuiltIn(type, data, options)(message, 0)

describe('the scripted models', () => {
  const question = { role: 'user', content: 'Where is my order?' }
  const result = { role: 'tool', content: { status: 'shipped' } }
  const chat = (messages: unknown[], toolCalls: number, tools: string[] = ['tool']) =>
    ask('ai-model', { op: 'chat', messages, tools }, { toolCalls }).body

  it('asks for the tools offered, one at a time, and then answers', () => {
    expect(chat([question], 2, ['search', 'tool'])).toEqual({
      tool: 'search',
      input: 'Where is my order?',
    })
    expect(chat([question, result], 2, ['search', 'tool'])).toMatchObject({ tool: 'tool' })
    expect(chat([question, result, result], 2)).toHaveProperty('answer')
  })

  it('answers at once when no tool is offered, or it needs none', () => {
    expect(chat([question], 2, [])).toHaveProperty('answer')
    expect(chat([question], 0)).toHaveProperty('answer')
  })

  it('still recommends from a history', () => {
    expect(ask('ai-model', { op: 'recommend', history: [] }).status).toBe(200)
    expect(ask('ai-model', { op: 'chat' }).status).toBe(400)
  })

  it('embeds the same text the same way, in the size asked for', () => {
    const embed = (text: string) =>
      ask('embedding-model', { op: 'embed', text }, { dimensions: 512 }).body as {
        vector: number[]
        dimensions: number
      }

    expect(embed('a')).toEqual(embed('a'))
    expect(embed('a').vector).not.toEqual(embed('b').vector)
    expect(embed('a').dimensions).toBe(512)
    expect(ask('embedding-model', { op: 'embed' }).status).toBe(400)
  })

  it('finds passages in the vector database, including ones put there', () => {
    const store = createBuiltIn('vector-db', data)
    const search = (k?: number) =>
      (
        store({ op: 'search', vector: [0.1, 0.2], ...(k && { k }) }, 0).body as {
          matches: { id: string; text: string; score: number }[]
        }
      ).matches

    expect(search()).toHaveLength(3)
    expect(search(1)).toHaveLength(1)
    const scores = search(5).map((match) => match.score)
    expect(scores).toEqual([...scores].sort((a, b) => b - a))

    const before = search(100).length
    expect(store({ op: 'upsert', id: 'new', text: 'A new passage', vector: [1] }, 0).status).toBe(
      200,
    )
    expect(search(100)).toHaveLength(before + 1)
  })

  it('counts a change to a store as a write', () => {
    expect(sideOf('vector-db', 'upsert')).toBe('write')
    expect(sideOf('vector-db', 'search')).toBe('read')
    expect(sideOf('database', 'put')).toBe('write')
    expect(sideOf('cache', 'set')).toBe('read')
  })
})

/** A project holding just these components, with these settings. */
function projectWith(...parts: [string, ComponentType, Record<string, unknown>?][]): Project {
  const project = createBlankProject()
  for (const [id, type, aws = {}] of parts) {
    project.nodes.push({ id, type, x: 0, y: 0, params: { aws, azure: {} } })
  }
  return project
}

const setup = (type: ComponentType, aws: Record<string, unknown> = {}) => {
  const project = projectWith(['x', type, aws])
  return setupOf(project, project.nodes.at(-1)!)
}

describe('the sizes of the AI boxes', () => {
  it('limits the embedding model by requests a minute, and charges by the token', () => {
    const { model, charges } = setup('embedding-model')

    expect(model).toMatchObject({ kind: 'limit', readRps: 100, serviceMs: 50 })
    expect(charges).toMatchObject([{ kind: 'request', units: 50, tiers: [{ usd: 0.02 }] }])
  })

  it('gives a function more speed with more memory, up to one vCPU', () => {
    const slow = setup('agent', { memoryMb: 128 }).model!
    const usual = setup('agent').model!
    const fast = setup('agent', { memoryMb: 1769 }).model!
    const faster = setup('agent', { memoryMb: 3008 }).model!

    expect(usual).toMatchObject({ kind: 'function', concurrency: 1000, timeoutMs: 30_000 })
    const own = (model: NodeModel) => (model.kind === 'function' ? model.serviceMs : 0)
    expect(own(slow)).toBeGreaterThan(own(usual))
    expect(own(usual)).toBeGreaterThan(own(fast))
    expect(own(faster)).toBe(own(fast))
  })

  it('charges a function for each request and for its running time', () => {
    const { charges, promise } = setup('tool', { memoryMb: 1024 })

    expect(charges).toMatchObject([
      { kind: 'request', tiers: [{ usd: 0.2 }] },
      { kind: 'run-time', gb: 1, tiers: [{ usd: 0.0000166667 }, {}, {}] },
    ])
    expect(promise!.value).toBe(0.9995)
  })

  const vectorDb = (vectors: number, dimensions: string) => {
    const project = projectWith(
      ['embed', 'embedding-model', { dimensions }],
      ['vectors', 'vector-db', { vectors }],
    )
    return setupOf(project, project.nodes.at(-1)!)
  }

  it('warns, and slows down, when the vector index does not fit in memory', () => {
    const small = vectorDb(100_000, '1024')
    const big = vectorDb(1_000_000, '1024')

    expect(small.model).toMatchObject({ kind: 'cluster', readMs: 20 })
    expect(small.warnings).toEqual([])
    expect(big.model).toMatchObject({ readMs: 200 })
    expect(big.warnings![0]).toContain('doesn’t fit in memory')
    // Shorter vectors take less room.
    expect(vectorDb(1_000_000, '256').warnings).toEqual([])
  })

  it('works out the index size the way the source does', () => {
    // 1.1 × (4 × 256 + 8 × 16) × 1,000,000 bytes, the source's own example.
    const size = vectorDb(1_000_000, '256').numbers.find((item) => item.label === 'Index size')!

    expect(size.fact.value).toBeCloseTo(1_267_200_000, -3)
  })

  it('shows a source or says estimate for every number', () => {
    for (const type of ['ai-model', 'embedding-model', 'vector-db', 'agent', 'tool'] as const) {
      for (const { label, fact } of setup(type).numbers) {
        expect(fact.estimate || fact.source !== null, `${type}: ${label}`).toBe(true)
      }
    }
  })
})

const visit = (component: string, stages: Visit[][] = [], rejected = false): Visit => ({
  component,
  side: 'read',
  rejected,
  stages,
})

/** Users → agent → llm, where either call can be turned away. */
const agentPaths: Variant[] = [
  {
    decisions: [
      { kind: 'call', component: 'agent', side: 'read', ok: true },
      { kind: 'call', component: 'llm', side: 'read', ok: true },
    ],
    root: visit('users', [[visit('agent', [[visit('llm')]])]]),
    ok: true,
  },
  {
    decisions: [{ kind: 'call', component: 'agent', side: 'read', ok: false }],
    root: visit('users', [[visit('agent', [], true)]]),
    ok: false,
  },
  {
    decisions: [
      { kind: 'call', component: 'agent', side: 'read', ok: true },
      { kind: 'call', component: 'llm', side: 'read', ok: false },
    ],
    root: visit('users', [[visit('agent', [[visit('llm', [], true)]])]]),
    ok: false,
  },
]

function agentLoad({ rps = 20, timeoutMs = 60_000, concurrency = 10, averageRps = 1 } = {}) {
  const input: LoadInput = {
    seed: 1,
    traffic: { rps, mix: { only: 1 }, durationS: 10, pattern: 'steady' },
    nodes: [
      { id: 'agent', name: 'Agent' },
      { id: 'llm', name: 'LLM' },
    ],
    models: {
      agent: { kind: 'function', concurrency, serviceMs: 100, spread: 0, timeoutMs },
      llm: { kind: 'limit', serviceMs: 900, spread: 0, readRps: 1000, writeRps: 0 },
    },
    profiles: [{ name: 'only', groups: [], error: null, variants: agentPaths }],
    requests: [{ name: 'only', label: 'Requests', p99Ms: 5000 }],
    audience: { videos: 1, users: 1, items: 1, skew: 0.8 },
    maxErrorRate: 0.001,
    hopMs: 0,
    timeoutMs: 60_000,
    failures: [],
    billing: {
      averageRps,
      natKbPerCall: 4,
      files: [],
      charges: {
        agent: [
          {
            kind: 'run-time',
            what: 'Running time',
            gb: 1,
            tiers: [{ upTo: null, usd: 0.0000166667 }],
            source: 'test',
          },
        ],
      },
    },
  }
  return runLoad(input)
}

describe('a function that waits for a model', () => {
  it('holds its place while it waits, so only so many requests get through', () => {
    // Ten at once, a second each: ten a second.
    const result = agentLoad()

    expect(result.ticks[0]!.errorRate).toBeCloseTo(0.5, 2)
    expect(result.ticks[9]!.errorRate).toBeCloseTo(0.5, 2)
    expect(result.bottleneck.component).toBe('agent')
    expect(result.bottleneck.text).toContain('10 can run at once')
  })

  it('copes with more when more can run at once', () => {
    expect(agentLoad({ concurrency: 40 }).summary.errorRate).toBe(0)
  })

  it('is stopped at its time limit', () => {
    expect(agentLoad({ rps: 1, timeoutMs: 500 }).summary.errorRate).toBe(1)
  })

  it('is paid for while it waits', () => {
    // One a second for a month, a second each, at 1 GB.
    const usd = agentLoad({ averageRps: 1 }).cost!.totalUsd

    expect(usd).toBeCloseTo(730 * 3600 * 0.0000166667, 1)
  })
})

describe('the network', () => {
  it('leaves functions outside it, and the vector database inside', () => {
    const project = projectWith(
      ['app', 'app-server'],
      ['agent', 'agent'],
      ['ai', 'ai-model'],
      ['vectors', 'vector-db'],
    )
    const design = {
      nodes: project.nodes,
      edges: [],
      network: { id: 'vpc', appPrivate: true, nat: 'none' as const, endpoints: false },
    }

    expect(route(design, 'agent', 'ai')).toEqual({ ok: true })
    expect(route(design, 'app', 'vectors')).toEqual({ ok: true })
    expect(route(design, 'app', 'ai').ok).toBe(false)
  })
})

describe('the blank canvas', () => {
  it('starts with one request, and is a project that can be saved', () => {
    const project = createBlankProject()

    expect(project.scenarioId).toBe('blank')
    expect(project.requests.map((request) => request.name)).toEqual(['ask'])
    expect(parseProject(project)).toEqual({ ok: true, project })
  })

  it('reads an old save, which has no requests of its own', () => {
    const old: Partial<Project> = createBlankProject()
    delete old.requests
    delete old.records

    expect(parseProject(old)).toMatchObject({ ok: true, project: { requests: [], records: '' } })
  })

  it('refuses two requests with one name', () => {
    const project = createBlankProject()
    project.requests.push({ ...project.requests[0]! })

    expect(parseProject(project)).toMatchObject({ ok: false })
  })

  const withRequest = (changes: Partial<Project['requests'][number]>) => {
    const project = createBlankProject()
    project.requests = [{ ...project.requests[0]!, ...changes }]
    return scenarioOf(project)
  }

  it('makes two samples that differ by what differs between requests', () => {
    const samples = (varies: 'nothing' | 'users' | 'items') =>
      withRequest({ varies, body: '{"question": "Why?"}' }).load.requests[0]!.samples

    expect(samples('items').map((sample) => sample.id)).toEqual(['7', '8'])
    expect(samples('users').map((sample) => sample.token)).toEqual(['alice', 'bob'])
    expect(samples('nothing')[0]).toEqual(samples('nothing')[1])
    expect(samples('nothing')[0]).toEqual({ path: '/ask', question: 'Why?' })
  })

  it('tests each request twice, against the status expected', () => {
    const { tests } = withRequest({ expect: 201 })
    const run = (status: number) => ({
      response: { status, body: null },
      trace: {} as never,
      timeMs: 1,
      error: null,
    })

    expect(tests.map((test) => test.name)).toEqual(['ask', 'ask, again'])
    expect(tests[0]!.check(run(201))).toBeNull()
    expect(tests[0]!.check(run(200))).toBe('Expected status 201, got 200.')
  })

  it('says what is wrong with starting records that are not JSON', () => {
    expect(parseRecords('')).toEqual({ records: {}, problem: null })
    expect(parseRecords('{"a": 1}')).toEqual({ records: { a: 1 }, problem: null })
    expect(parseRecords('{nope').problem).toContain('JSON')
    expect(parseRecords('[1]').problem).toContain('{')
  })

  it('sends a request to the box it names', async () => {
    const project = projectWith(['gateway', 'api-gateway'], ['cdn', 'cdn'])
    project.edges = [
      { from: 'users', to: 'gateway' },
      { from: 'users', to: 'cdn' },
    ]
    project.nodes.find((node) => node.id === 'gateway')!.code =
      'async function handle() { return { status: 200, body: "gateway" } }'
    project.requests[0]!.to = 'gateway'

    const runs = await runLogic(buildJob(project, scenarioOf(project)), host())

    expect(runs[0]!.response?.body).toBe('gateway')
  })
})

describe('the example agent', () => {
  const profileOf = (project: Project) =>
    runProfile(buildProfileJob(project, scenarioOf(project)), host())

  const loadOf = async (project: Project) =>
    runLoad(buildLoadInput(project, scenarioOf(project), await profileOf(project)))

  /** The example with a change to one component's settings. */
  function example(id?: string, aws?: Record<string, unknown>) {
    const project = exampleProject()
    const node = project.nodes.find((item) => item.id === id)
    if (node && aws) node.params.aws = aws
    return project
  }

  it('is a project that can be saved', () => {
    const project = exampleProject()

    expect(parseProject(project)).toEqual({ ok: true, project })
  })

  it('answers, and shows every box it went through', async () => {
    const project = exampleProject()
    const scenario = scenarioOf(project)
    const runs = await runLogic(buildJob(project, scenario), host())

    for (const [i, test] of scenario.tests.entries()) {
      expect(judge(test, runs[i]!)).toEqual({ passed: true, reason: null })
    }
    const path = describePath(runs[0]!.trace)
    for (const id of ['gateway', 'agent', 'embed', 'vectors', 'ai', 'tool', 'db']) {
      expect(path).toContain(id)
    }
    expect(runs[0]!.response!.body).toHaveProperty('answer')
  })

  it('crosses the sandbox filter unchanged', async () => {
    const profiles = await profileOf(exampleProject())

    expect(messageSchema.parse({ type: 'profiled', profiles })).toEqual({
      type: 'profiled',
      profiles,
    })
  })

  it('meets its target under the starting load, and costs money', async () => {
    const result = await loadOf(exampleProject())

    expect(result.errors).toEqual([])
    expect(result.summary.types.ask).toMatchObject({ meets: true })
    expect(result.cost!.totalUsd).toBeGreaterThan(0)
  })

  it('is slower and dearer with more tool calls', async () => {
    const one = await loadOf(example('ai', { toolCalls: 1 }))
    const three = await loadOf(example('ai', { toolCalls: 3 }))

    expect(three.summary.p50Ms!).toBeGreaterThan(one.summary.p50Ms! + 1000)
    expect(three.cost!.totalUsd).toBeGreaterThan(one.cost!.totalUsd)
    expect(three.summary.nodes.ai!.peakArrivals).toBeCloseTo(
      2 * one.summary.nodes.ai!.peakArrivals,
      0,
    )
  })

  it('names the embedding model when it is the limit', async () => {
    const project = exampleProject()
    project.traffic.rps = 300
    const result = await loadOf(project)

    expect(result.bottleneck.component).toBe('embed')
    expect(result.summary.errorRate).toBeGreaterThan(0.5)
  })
})
