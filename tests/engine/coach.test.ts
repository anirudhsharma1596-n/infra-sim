// What the coach finds. It must only report what the app knows to be true, and
// stay quiet about what is fine.
import { describe, expect, it } from 'vitest'
import type { ComponentType } from '../../src/catalog/types.ts'
import { findIssues, type CoachInput } from '../../src/engine/coach.ts'
import type { LoadResult, NodeModel } from '../../src/engine/load/types.ts'
import type { Call, RequestRun } from '../../src/engine/logic/types.ts'

const node = (id: string, type: ComponentType) => ({ id, type })

const call = (component: string, calls: Call[] = []): Call => ({
  component,
  type: 'app-server',
  status: 200,
  startMs: 0,
  endMs: 1,
  calls,
  memory: [],
})

const run = (trace: Call): RequestRun => ({
  response: { status: 200, body: null },
  trace,
  timeMs: 1,
  error: null,
})

const passed = (trace: Call) => ({ name: 'It answers', passed: true, reason: null, run: run(trace) })

const fleet = (instances: number, zones: number): NodeModel => ({
  kind: 'pool',
  instances,
  servers: instances * 8,
  serviceMs: 10,
  spread: 0.5,
  queueMax: 100,
  memoryItems: 0,
  fleet: { max: 0, zones, startS: 90, scaleAt: 0.7, balancer: null },
})

/** Users, a gateway and two app servers in two zones: nothing wrong with it. */
const design = (): CoachInput => ({
  nodes: [node('users', 'users'), node('gateway', 'api-gateway'), node('app', 'app-server')],
  edges: [
    { from: 'users', to: 'gateway' },
    { from: 'gateway', to: 'app' },
  ],
  models: { app: fleet(2, 2) },
  warnings: [],
  tests: [passed(call('users', [call('gateway', [call('app')])]))],
  load: null,
  maxErrorRate: 0.001,
})

const load = (over: Partial<LoadResult> = {}): LoadResult =>
  ({
    summary: { types: {}, nodes: {} },
    ticks: [],
    hitRatios: [],
    queues: [],
    errors: [],
    bottleneck: { component: null, text: 'No bottleneck.' },
    ...over,
  }) as unknown as LoadResult

const busy = (peakUtilisation: number, rejected = 0) =>
  load({
    summary: {
      types: {},
      nodes: { app: { peakArrivals: 100, peakUtilisation, peakQueue: 0, rejected } },
    } as unknown as LoadResult['summary'],
  })

const titles = (input: CoachInput) => findIssues(input).map((finding) => finding.title)

describe('a design with nothing wrong', () => {
  it('has no findings', () => {
    expect(findIssues(design())).toEqual([])
    expect(findIssues({ ...design(), load: busy(0.5) })).toEqual([])
  })
})

describe('tests', () => {
  it('reports a failed one with the reason the app gave', () => {
    const input = design()
    input.tests!.push({
      name: 'It remembers',
      passed: false,
      reason: 'It forgot.',
      run: input.tests![0]!.run,
    })

    expect(findIssues(input)).toEqual([
      {
        level: 'problem',
        title: 'Test 2 fails: It remembers',
        detail: 'It forgot.',
        nodes: [],
      },
    ])
  })
})

describe('a component no request reaches', () => {
  it('is reported when it has no arrow to it', () => {
    const input = design()
    input.nodes.push(node('db', 'database'))

    expect(titles(input)).toEqual(['Nothing calls db'])
  })

  it('is reported when its caller never calls it', () => {
    const input = design()
    input.tests = [passed(call('users', [call('gateway')]))]

    const [finding] = findIssues(input)

    expect(finding!.title).toBe('No request reaches app')
    expect(finding!.detail).toContain('gateway has an arrow to it')
    expect(finding!.lead).toContain("send('app'")
    expect(finding!.nodes).toEqual(['app', 'gateway'])
  })

  it('is not guessed at before the tests have run', () => {
    expect(titles({ ...design(), tests: null })).toEqual([])
  })

  it('names only the first one missed along a path', () => {
    const input = design()
    input.nodes.push(node('db', 'database'))
    input.edges.push({ from: 'app', to: 'db' })
    input.tests = [passed(call('users', [call('gateway')]))]

    expect(titles(input)).toEqual(['No request reaches app'])
  })

  it('counts what the load test reached', () => {
    const input = { ...design(), load: busy(0.5) }
    input.tests = [passed(call('users', [call('gateway')]))]

    expect(titles(input)).toEqual([])
  })

  it('leaves the virtual network alone, as nothing calls it', () => {
    const input = design()
    input.nodes.push(node('vpc', 'virtual-network'))

    expect(titles(input)).toEqual([])
  })
})

describe('load', () => {
  it('reports what turned requests away', () => {
    const [finding] = findIssues({ ...design(), load: busy(1.5625, 1200) })

    expect(finding).toMatchObject({ level: 'problem', title: 'app is overloaded', nodes: ['app'] })
    expect(finding!.detail).toContain('156%')
    expect(finding!.detail).toContain('1,200')
    expect(finding!.lead).toContain('instances')
  })

  it('warns when something is nearly full', () => {
    const [finding] = findIssues({ ...design(), load: busy(0.85) })

    expect(finding).toMatchObject({ level: 'risk', title: 'app is nearly full' })
    expect(finding!.detail).toContain('85%')
  })

  it('reports each kind of request that misses its target', () => {
    const summary = {
      nodes: {},
      types: {
        ask: { label: 'Ask', p99Ms: 5100, errorRate: 0.12, targetP99Ms: 3000, meets: false },
        see: { label: 'See', p99Ms: 100, errorRate: 0, targetP99Ms: 500, meets: true },
      },
    } as unknown as LoadResult['summary']

    const findings = findIssues({
      ...design(),
      load: load({ summary, bottleneck: { component: 'app', text: 'app is the limit.' } }),
    })

    expect(findings.map((finding) => finding.title)).toEqual(['Ask misses its target'])
    expect(findings[0]!.detail).toBe(
      'p99 is 5.1 s, and should be under 3.0 s. 12% of requests fail, and under 0.1% may. app is the limit.',
    )
  })

  it('reports messages that wait too long', () => {
    const queues = [{ component: 'queue', peakBacklog: 900, left: 400, oldestS: 40 }]

    const [finding] = findIssues({ ...design(), load: load({ queues }) })

    expect(finding).toMatchObject({ title: 'Messages pile up in queue', level: 'problem' })
    expect(finding!.detail).toContain('40 s')
  })

  it('warns about a cache that rarely helps', () => {
    const hitRatios = [
      { holder: 'cache', inMemory: false, key: 'video:1', items: 'videos', ratio: 0.12 },
      { holder: 'cache', inMemory: false, key: 'catalog', items: null, ratio: 0.99 },
    ] as LoadResult['hitRatios']

    const findings = findIssues({ ...design(), load: load({ hitRatios }) })

    expect(findings.map((finding) => finding.title)).toEqual(['cache rarely helps'])
    expect(findings[0]!.detail).toContain('12%')
  })

  it('reports a mistake in the code that only the load test met', () => {
    const errors = [{ component: 'app', line: 3, message: 'x is not defined' }]

    const [finding] = findIssues({ ...design(), load: load({ errors }) })

    expect(finding).toMatchObject({ title: 'The load test hit a code mistake', nodes: ['app'] })
    expect(finding!.detail).toContain('app, line 3: x is not defined')
  })
})

describe('availability zones', () => {
  it('names everything in one zone together', () => {
    const input = design()
    input.nodes.push(node('cache', 'cache'))
    input.edges.push({ from: 'app', to: 'cache' })
    input.tests = [passed(call('users', [call('gateway', [call('app', [call('cache')])])]))]
    input.models = {
      app: fleet(2, 1),
      cache: {
        ...fleet(1, 1),
        fleet: undefined,
        replicas: { replicas: 0, zones: 3, failoverS: 1, replaceS: 1 },
      } as NodeModel,
    }

    const [finding] = findIssues(input)

    expect(finding).toMatchObject({
      level: 'risk',
      title: 'app and cache run in one availability zone',
      nodes: ['app', 'cache'],
    })
    expect(finding!.lead).toBe(
      'It is a setting, not a new component: set app’s Availability zones to 2 or more, with 2 instances or more and set cache’s Availability zones to 2 or more, with a replica.',
    )
  })

  it('counts one server as one zone, however many are allowed', () => {
    expect(titles({ ...design(), models: { app: fleet(1, 3) } })).toEqual([
      'app runs in one availability zone',
    ])
  })
})

describe('money', () => {
  const tick = (twice: number) =>
    ({ payments: { charged: 500, twice, toldFailed: 0 } }) as LoadResult['ticks'][number]

  it('says when customers are charged twice, and what to send', () => {
    const [finding] = findIssues({ ...design(), load: load({ ticks: [tick(6), tick(4)] }) })

    expect(finding).toMatchObject({
      level: 'problem',
      title: 'Customers are charged twice',
      detail: 'In the load test 10 of the 1,000 customers charged paid more than once.',
    })
    expect(finding!.lead).toContain('a key')
  })

  it('says nothing when everyone paid once', () => {
    expect(findIssues({ ...design(), load: load({ ticks: [tick(0)] }) })).toEqual([])
  })
})

describe('risky settings', () => {
  it('passes on the warnings the settings already give', () => {
    const warnings = [{ node: 'app', text: 'A write can be lost.' }]

    expect(findIssues({ ...design(), warnings })).toEqual([
      { level: 'risk', title: 'app has a risky setting', detail: 'A write can be lost.', nodes: ['app'] },
    ])
  })
})

it('puts problems before risks', () => {
  const input = { ...design(), models: { app: fleet(1, 1) }, load: busy(2, 50) }

  expect(findIssues(input).map((finding) => finding.level)).toEqual(['problem', 'risk'])
})
