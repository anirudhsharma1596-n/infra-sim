// A circuit breaker: after too many failures it stops calling, answers at once,
// and later tries a few again. And the retries it is there to stop.
import { describe, expect, it } from 'vitest'
import { setupOf } from '../../src/catalog/setup.ts'
import type { ComponentType } from '../../src/catalog/types.ts'
import { findIssues } from '../../src/engine/coach.ts'
import { addNode, connectionProblem } from '../../src/engine/design.ts'
import {
  afterSecond,
  atSecond,
  initialBreaker,
  lets,
  type BreakerRule,
} from '../../src/engine/load/breaker.ts'
import { buildLoadInput, buildProfileJob } from '../../src/engine/load/job.ts'
import { runProfile } from '../../src/engine/load/profile.ts'
import { runLoad } from '../../src/engine/load/run.ts'
import { retried } from '../../src/engine/load/soFar.ts'
import type { Visit } from '../../src/engine/load/types.ts'
import { VirtualClock } from '../../src/engine/logic/clock.ts'
import { buildJob } from '../../src/engine/logic/job.ts'
import { runLogic } from '../../src/engine/logic/run.ts'
import { route } from '../../src/engine/network.ts'
import type { Failure, Project } from '../../src/engine/project.ts'
import { lineOf, loadHandler } from '../../src/sandbox/compile.ts'
import { blankScenario, createBlankProject } from '../../src/scenarios/blank/index.ts'

const rule: BreakerRule = { failShare: 0.5, openS: 10, probes: 5 }

/** Runs a breaker second by second. `failing` is the share of calls that fail. */
function watch(failing: number[], calls = 100) {
  let state = initialBreaker
  return failing.map((share, second) => {
    state = atSecond(rule, state, second)
    const seen = { phase: state.phase, passed: lets(rule, state, calls) }
    state = afterSecond(rule, state, { passed: seen.passed, failed: seen.passed * share }, second)
    return seen
  })
}

const phases = (seen: ReturnType<typeof watch>) => seen.map((item) => item.phase)
const times = <T>(length: number, value: T) => Array<T>(length).fill(value)

describe('a circuit breaker, second by second', () => {
  it('lets everything through while most calls work', () => {
    const seen = watch([0, 0.2, 0.49, 0])

    expect(phases(seen)).toEqual(times(4, 'closed'))
    expect(seen.map((item) => item.passed)).toEqual(times(4, 100))
  })

  it('opens after a second in which enough of them fail', () => {
    const seen = watch([0, 0.5, 0, 0])

    expect(phases(seen)).toEqual(['closed', 'closed', 'open', 'open'])
    expect(seen.map((item) => item.passed)).toEqual([100, 100, 0, 0])
  })

  it('stays open for its time, tries a few, and closes if they work', () => {
    const seen = watch([1, ...times(12, 0)])

    expect(phases(seen)).toEqual(['closed', ...times(10, 'open'), 'half-open', 'closed'])
    expect(seen[11]!.passed).toBe(5)
    expect(seen[12]!.passed).toBe(100)
  })

  it('opens again if the few it tries fail', () => {
    const seen = watch([1, ...times(10, 0), 1, 0, 0])

    expect(phases(seen).slice(11)).toEqual(['half-open', 'open', 'open'])
  })

  it('keeps waiting to try when nothing is sent to it', () => {
    const waiting = { phase: 'half-open', since: 3 } as const

    expect(afterSecond(rule, waiting, { passed: 0, failed: 0 }, 3)).toEqual(waiting)
  })
})

const host = () => ({
  clock: new VirtualClock(),
  nextTurn: () => new Promise<void>((resolve) => setImmediate(resolve)),
  load: loadHandler,
  lineOf,
})

const charge = (extra = '', to = 'breaker') =>
  `await send('${to}', { op: 'charge', order: req.token, amount: 30${extra} })`

const once = `async function handle(req, send) {
  const paid = ${charge()}
  return { status: paid.status, body: paid.body }
}`

/** Tries up to three times, unless the answer is a yes. */
const retrying = (extra = '', to = 'breaker') => `async function handle(req, send) {
  let paid
  for (let i = 0; i < 3; i++) {
    paid = ${charge(extra, to)}
    if (paid.status === 200) break
  }
  return { status: paid.status, body: paid.body }
}`

interface Design {
  /** The app server's code. */
  code?: string
  /** The payment box's settings. */
  pay?: Record<string, unknown>
  breaker?: Record<string, unknown>
  /** Leave the breaker out: the app server calls the provider itself. */
  direct?: boolean
  /** Put a queue and a second server between the app and the breaker. */
  worker?: string
  failures?: Failure[]
}

/** Users → API gateway → App server → Circuit breaker → Payment provider. */
function design({ code, pay = {}, breaker = {}, direct, worker, failures = [] }: Design = {}) {
  let project: Project = {
    ...createBlankProject(),
    requests: [
      { name: 'buy', path: '/buy', varies: 'users', body: '', p99Ms: 5000, expect: 200 },
    ],
    traffic: { rps: 100, mix: { buy: 1 }, durationS: 60, pattern: 'steady', averageRps: 5 },
    failures,
  }
  const add = (type: ComponentType, changes: { code?: string; aws?: Record<string, unknown> }) => {
    const added = addNode(project, type, { x: 0, y: 0 }, changes.aws)
    project = {
      ...added.project,
      nodes: added.project.nodes.map((node) =>
        node.id === added.id && changes.code ? { ...node, code: changes.code } : node,
      ),
    }
    return added.id
  }

  const api = add('api-gateway', { code: `async function handle(req, send) { return send('app', req) }` })
  const own = code ?? (direct ? retrying('', 'pay') : once)
  const app = add('app-server', {
    code: worker
      ? `async function handle(req, send) {
  await send('queue', { token: req.token })
  return { status: 202, body: null }
}`
      : own,
  })
  const edges: [string, string][] = [
    ['users', api],
    [api, app],
  ]
  let caller = app
  if (worker) {
    const queue = add('queue', { aws: { concurrency: 1000 } })
    caller = add('app-server', { code: worker })
    edges.push([app, queue], [queue, caller])
  }
  if (direct) {
    edges.push([caller, add('payment', { aws: pay })])
  } else {
    const box = add('circuit-breaker', { aws: breaker })
    edges.push([caller, box], [box, add('payment', { aws: pay })])
  }
  return { ...project, edges: edges.map(([from, to]) => ({ from, to })) }
}

async function test(project: Project) {
  const [first] = await runLogic(buildJob(project, blankScenario(project)), host())
  return first!
}

async function profile(project: Project) {
  const [first] = await runProfile(buildProfileJob(project, blankScenario(project)), host())
  return first!
}

async function load(project: Project) {
  const profiles = await runProfile(buildProfileJob(project, blankScenario(project)), host())
  const input = buildLoadInput(project, blankScenario(project), profiles)
  return { input, result: runLoad(input) }
}

describe('a circuit breaker in a test run', () => {
  it('passes a call on, and the answer back', async () => {
    const run = await test(design())

    expect(run.response).toEqual({ status: 200, body: { paid: true } })
    const breaker = run.trace.calls[0]!.calls[0]!.calls[0]!
    expect(breaker.component).toBe('breaker')
    expect(breaker.calls[0]!.component).toBe('pay')
  })

  it('stands in front of one thing', () => {
    const project = design()
    const { project: more, id } = addNode(project, 'object-storage', { x: 0, y: 0 })

    expect(connectionProblem(more, 'breaker', id)).toMatch(/already protects Payment provider/)
  })

  it('says so when it has nothing behind it', async () => {
    const project = design()
    const run = await test({
      ...project,
      edges: project.edges.filter((edge) => edge.from !== 'breaker'),
    })

    expect(run.response!.status).toBe(503)
    expect(run.error!.message).toMatch(/nothing behind it/)
  })

  it('is part of the server calling it, so a private subnet treats it the same', () => {
    const { nodes, edges } = design()
    const network = (nat: 'none' | 'one') => ({
      nodes,
      edges,
      network: { id: 'vpc', appPrivate: true, nat, endpoints: false },
    })

    expect(route(network('none'), 'app', 'breaker')).toEqual({ ok: true })
    expect(route(network('none'), 'breaker', 'pay').ok).toBe(false)
    expect(route(network('one'), 'breaker', 'pay')).toEqual({ ok: true, via: 'vpc' })
  })

  it('costs nothing and has no promise of its own', () => {
    const project = design()
    const setup = setupOf(project, project.nodes.find((node) => node.id === 'breaker')!)

    expect(setup.model).toMatchObject({ kind: 'breaker', failShare: 0.5, openS: 10, probes: 5 })
    expect(setup.charges).toEqual([])
    expect(setup.promise).toBeNull()
  })
})

/** Every call to one component on a path, in the order made. */
function callsTo(visit: Visit, component: string): Visit[] {
  const below = visit.stages.flat().flatMap((child) => callsTo(child, component))
  return visit.component === component ? [visit, ...below] : below
}

describe('the paths a load run finds', () => {
  it('has one path for an open breaker, however often the code tries', async () => {
    const { variants } = await profile(design({ code: retrying() }))
    const refused = variants.filter((variant) =>
      variant.decisions.some((item) => item.kind === 'call' && item.component === 'breaker' && !item.ok),
    )

    expect(refused).toHaveLength(1)
    const tries = callsTo(refused[0]!.root, 'breaker')
    expect(tries.map((item) => item.rejected)).toEqual([true, true, true])
    expect(tries.map((item) => item.error)).toEqual([true, true, true])
    expect(tries.map((item) => item.repeat ?? false)).toEqual([false, true, true])
    expect(refused[0]!.ok).toBe(false)
  })

  it('marks a try after a failure, and what it leads to', async () => {
    const { variants } = await profile(design({ code: retrying() }))
    const allFail = variants.find((variant) => callsTo(variant.root, 'pay').length === 3)!

    expect(callsTo(allFail.root, 'pay').map((item) => item.repeat ?? false)).toEqual([
      false,
      true,
      true,
    ])
  })

  it('does not call a second go after a yes a try', async () => {
    const code = `async function handle(req, send) {
  ${charge()}
  const paid = ${charge()}
  return { status: paid.status, body: paid.body }
}`
    const { variants } = await profile(design({ code }))

    expect(callsTo(variants[0]!.root, 'breaker').map((item) => item.repeat)).toEqual([
      undefined,
      undefined,
    ])
  })

  it('calls it a try even with a new key each time', async () => {
    const { variants } = await profile(design({ code: retrying(', key: req.token + i') }))
    const refused = variants.find((variant) => callsTo(variant.root, 'breaker')[0]?.rejected)!

    expect(callsTo(refused.root, 'breaker').map((item) => item.repeat ?? false)).toEqual([
      false,
      true,
      true,
    ])
  })
})

/** The provider is down from second 10 until second 30. */
const outage: Failure[] = [{ kind: 'ai-down', target: 'pay', atS: 10, forS: 20 }]

describe('a load run with a provider that goes down', () => {
  it('gets three times the calls when the code tries three times', async () => {
    const { result } = await load(design({ direct: true, failures: outage }))
    const at = (second: number) => result.ticks[second]!.nodes.pay!

    expect(at(5).arrivals).toBeCloseTo(100, 5)
    expect(at(5).repeats).toBeUndefined()
    expect(at(20).arrivals).toBeCloseTo(300, 5)
    expect(at(20).repeats).toBeCloseTo(200, 5)
    const [worst] = retried(result.ticks)
    expect(worst).toMatchObject({ component: 'pay', second: 10 })
    expect(worst!.calls / (worst!.calls - worst!.repeats)).toBeCloseTo(3, 5)
  })

  it('stops being called once the breaker opens, and is called again when it is back', async () => {
    const project = design({ code: retrying(), breaker: { openS: 5 }, failures: outage })
    const { result } = await load(project)
    const pay = result.ticks.map((tick) => tick.nodes.pay!.arrivals)
    const breaker = result.ticks.map((tick) => tick.nodes.breaker!)

    expect(breaker[5]!.breaker).toBe('closed')
    // It hears of the failures in the second they happen, and acts on the next.
    expect(pay[10]).toBeCloseTo(300, 5)
    expect(breaker[11]!.breaker).toBe('open')
    // Nothing but a few tries while it is down.
    for (const second of pay.keys()) {
      if (second > 10 && second < 30) expect(pay[second]).toBeLessThanOrEqual(5.01)
    }
    expect(breaker[12]!.rejected).toBeCloseTo(300, 5)
    expect(breaker[16]!.breaker).toBe('half-open')
    expect(pay[16]).toBeCloseTo(5, 5)
    for (const second of pay.keys()) {
      if (second < 36) continue
      expect(breaker[second]!.breaker).toBe('closed')
      expect(pay[second]).toBeCloseTo(100, 5)
    }
    const said = result.events.map((event) => event.text).join(' ')
    expect(said).toMatch(/Circuit breaker opened/)
    expect(said).toMatch(/Circuit breaker closed/)
    // Opening again and again while it stays down isn't news.
    expect(said.match(/opened/g)).toHaveLength(1)
  })

  it('leaves a provider that only fails now and then alone', async () => {
    const project = design({ code: retrying(), pay: { errorPct: 1, lostPct: 2 } })
    const { result } = await load(project)

    expect(new Set(result.ticks.map((tick) => tick.nodes.breaker!.breaker))).toEqual(
      new Set(['closed']),
    )
    expect(result.events.filter((event) => /breaker/i.test(event.text))).toEqual([])
  })

  it('keeps messages waiting, and they are handled once it is back', async () => {
    const worker = `async function handle(req, send) {
  const paid = ${charge(', key: req.token')}
  return { status: paid.status, body: paid.body }
}`
    const { result } = await load(design({ worker, breaker: { openS: 5 }, failures: outage }))

    expect(result.ticks[20]!.nodes.pay!.arrivals).toBeLessThanOrEqual(5.01)
    expect(result.queues[0]!.peakBacklog).toBeGreaterThan(1000)
    expect(result.queues[0]!.left).toBe(0)
  })

  it('is not called overloaded by the coach for being open', async () => {
    const project = design({ code: retrying(), failures: outage })
    const { input, result } = await load(project)
    const titles = findIssues({
      nodes: project.nodes,
      edges: project.edges,
      models: input.models,
      warnings: [],
      tests: null,
      load: result,
      maxErrorRate: input.maxErrorRate,
    }).map((finding) => finding.title)

    expect(titles.filter((title) => title.startsWith('breaker'))).toEqual([])
  })
})
