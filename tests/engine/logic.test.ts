import { describe, expect, it } from 'vitest'
import { buildJob } from '../../src/engine/logic/job.ts'
import { judge } from '../../src/engine/logic/judge.ts'
import { describePath } from '../../src/engine/logic/path.ts'
import { runLogic } from '../../src/engine/logic/run.ts'
import { VirtualClock } from '../../src/engine/logic/clock.ts'
import type { Call, RequestRun } from '../../src/engine/logic/types.ts'
import type { Project } from '../../src/engine/project.ts'
import { lineOf, loadHandler } from '../../src/sandbox/compile.ts'
import { streaming } from '../../src/scenarios/streaming/index.ts'
import { referenceProject } from '../../src/scenarios/streaming/solution.ts'

const run = (project: Project) =>
  runLogic(buildJob(project, streaming), {
    clock: new VirtualClock(),
    nextTurn: () => new Promise<void>((resolve) => setImmediate(resolve)),
    load: loadHandler,
    lineOf,
  })

const verdicts = (runs: RequestRun[]) =>
  streaming.tests.map((test, i) => judge(test, runs[i]!).passed)

/** The working solution, with one component's code replaced. */
function withCode(id: string, code: string): Project {
  const project = referenceProject()
  project.nodes.find((node) => node.id === id)!.code = code
  return project
}

/** The solution's wiring without a load balancer or network, with starting code. */
function starterProject(): Project {
  const project = referenceProject()
  for (const node of project.nodes) delete node.code
  project.nodes = project.nodes.filter((node) => !['lb', 'vpc'].includes(node.id))
  project.edges = project.edges.filter((edge) => edge.from !== 'lb' && edge.to !== 'lb')
  project.edges.push({ from: 'gateway', to: 'app' })
  return project
}

const app = (body: string) => `async function handle(req, send, memory) {\n${body}\n}`

/** Test numbers, counting from 0. */
const CATALOG = 1
const CATALOG_AGAIN = 2
const VIDEO_REPLAY = 4
const AI_DOWN = 6

const flatten = (call: Call): Call[] => [call, ...call.calls.flatMap(flatten)]

describe('the streaming logic tests', () => {
  it('has the seven tests from the spec', () => {
    expect(streaming.tests).toHaveLength(7)
  })

  it('passes all seven with the reference solution', async () => {
    const runs = await run(referenceProject())
    const failures = streaming.tests
      .map((test, i) => ({ test: test.name, ...judge(test, runs[i]!) }))
      .filter((verdict) => !verdict.passed)
    expect(failures).toEqual([])
  })

  it('passes only the two that need no changes with the starter code', async () => {
    expect(verdicts(await run(starterProject()))).toEqual([
      false,
      true,
      false,
      true,
      false,
      false,
      false,
    ])
  })
})

describe('wiring problems', () => {
  it('explains that Users has nothing to call', async () => {
    const [first] = await run(streaming.createProject())
    expect(first!.error?.message).toBe(
      "Users isn't connected to an API gateway, a load balancer or a CDN, so this request has nowhere to go.",
    )
  })

  it('names the line that sends along a missing arrow', async () => {
    const project = starterProject()
    project.edges = project.edges.filter((edge) => edge.to !== 'app')
    const runs = await run(project)
    expect(runs[CATALOG]!.error).toMatchObject({
      component: 'gateway',
      message: `gateway isn't connected to "app". Draw an arrow between them on the canvas first.`,
    })
    expect(runs[CATALOG]!.error?.line).toBeGreaterThan(0)
  })

  it('lists the ids it can use when one is wrong', async () => {
    const runs = await run(withCode('gateway', app("  return send('aap', req)")))
    expect(runs[CATALOG]!.error?.message).toBe(
      `There is no component called "aap". gateway can call: lb.`,
    )
  })
})

describe('code errors', () => {
  it('names the component and line of a runtime error', async () => {
    const runs = await run(
      withCode('app', app('  const a = 1\n  const b = null\n  return b.value')),
    )
    expect(runs[CATALOG]!.error).toMatchObject({ component: 'app', line: 4 })
    expect(runs[CATALOG]!.error?.message).toMatch(/^TypeError: /)
  })

  it('names the line of a syntax error', async () => {
    const runs = await run(withCode('app', 'async function handle(req) {\n  return (\n}'))
    expect(runs[CATALOG]!.error).toMatchObject({ component: 'app', line: 3 })
    expect(runs[CATALOG]!.error?.message).toMatch(/^SyntaxError: /)
  })

  it('asks for a function called handle', async () => {
    const runs = await run(withCode('app', 'const x = 1'))
    expect(runs[CATALOG]!.error?.message).toBe('Define a function called handle.')
  })

  it('asks for a status and a body', async () => {
    const runs = await run(withCode('app', app('  return 42')))
    expect(runs[CATALOG]!.error).toMatchObject({
      component: 'app',
      message: 'handle must return { status, body }.',
    })
  })

  it('stops a component that calls far too often', async () => {
    const loop = "  for (let i = 0; i < 1000; i++) await send('db', { op: 'get', key: 'x' })"
    const runs = await run(withCode('app', app(loop)))
    expect(runs[CATALOG]!.error?.message).toMatch(/more than 200 calls/)
  })

  it('reports a mistake even when the caller ignores the bad status', async () => {
    const project = withCode('app', app('  return missing'))
    project.nodes.find((node) => node.id === 'gateway')!.code = app(
      "  await send('lb', req)\n  return { status: 200, body: [] }",
    )
    const runs = await run(project)
    expect(runs[CATALOG]!.error).toMatchObject({ component: 'app', line: 2 })
  })
})

describe('the simulation', () => {
  const twoCalls = {
    inTurn: app(
      "  await send('db', { op: 'get', key: 'catalog' })\n  await send('ai', { op: 'recommend', history: [] })\n  return { status: 200, body: [] }",
    ),
    together: app(
      "  await Promise.all([\n    send('db', { op: 'get', key: 'catalog' }),\n    send('ai', { op: 'recommend', history: [] }),\n  ])\n  return { status: 200, body: [] }",
    ),
  }

  it('overlaps calls that are made together', async () => {
    const inTurn = (await run(withCode('app', twoCalls.inTurn)))[CATALOG]!.timeMs
    const together = (await run(withCode('app', twoCalls.together)))[CATALOG]!.timeMs
    expect(together).toBeLessThan(inTurn)
  })

  it('answers 503 for a component that is down, without throwing', async () => {
    const code = app(
      "  const reply = await send('ai', { op: 'recommend', history: [] })\n  return { status: 200, body: reply.status }",
    )
    const runs = await run(withCode('app', code))
    expect(runs[AI_DOWN]!.error).toBeNull()
    expect(runs[AI_DOWN]!.response).toEqual({ status: 200, body: 503 })
  })

  it('records hits in the Cache and in a component’s memory', async () => {
    const runs = await run(referenceProject())
    const lookup = flatten(runs[CATALOG_AGAIN]!.trace).find((call) => call.type === 'cache')
    expect(lookup).toMatchObject({ op: 'get', key: 'catalog', status: 200 })
    const cdn = flatten(runs[VIDEO_REPLAY]!.trace).find((call) => call.type === 'cdn')
    expect(cdn?.memory).toEqual([{ key: '/video/7', hit: true }])
  })

  it('copies messages, so one component cannot change another’s data', async () => {
    const code = app(
      "  const first = await send('db', { op: 'get', key: 'catalog' })\n  first.body.length = 0\n  const second = await send('db', { op: 'get', key: 'catalog' })\n  return { status: 200, body: second.body.length }",
    )
    const runs = await run(withCode('app', code))
    expect(runs[CATALOG]!.response?.body).toBeGreaterThan(0)
  })

  it('gives the same result every time', async () => {
    expect(await run(referenceProject())).toEqual(await run(referenceProject()))
  })

  it('reports which component is running, including when a call returns', async () => {
    const entered: string[] = []
    await runLogic(buildJob(referenceProject(), streaming), {
      clock: new VirtualClock(),
      nextTurn: () => new Promise<void>((resolve) => setImmediate(resolve)),
      load: loadHandler,
      lineOf,
      onEnter: (request, component) => request === CATALOG && entered.push(component),
    })
    // So an endless loop after a call is blamed on the right component.
    expect(entered).toEqual(['gateway', 'app', 'gateway'])
  })
})

describe('load balancer and virtual network', () => {
  it('passes a request on unchanged, and needs a server behind it', async () => {
    const project = referenceProject()
    project.edges = project.edges.filter((edge) => edge.from !== 'lb')
    const runs = await run(project)
    expect(runs[CATALOG]!.error?.message).toBe(
      'lb has no servers behind it. Draw an arrow from it to an app server.',
    )
    expect(runs[CATALOG]!.response?.status).toBe(503)
  })

  it('says why a private server cannot reach a service', async () => {
    const project = referenceProject()
    project.nodes.find((node) => node.id === 'vpc')!.params.aws = { appSubnet: 'private' }
    const runs = await run(project)
    expect(runs[CATALOG]!.error).toMatchObject({
      component: 'app',
      message:
        "app can't reach db from its private subnet. Add a NAT gateway or a gateway endpoint in the virtual network's settings.",
    })
    expect(runs[CATALOG]!.error?.line).toBeGreaterThan(0)
  })
})

describe('describePath', () => {
  it('shows where a request went, with cache hits and misses', async () => {
    const runs = await run(referenceProject())
    expect(describePath(runs[CATALOG]!.trace)).toBe(
      'users → gateway → lb → app → [cache get (miss), db get, cache set]',
    )
    expect(describePath(runs[VIDEO_REPLAY]!.trace)).toBe('users → cdn (memory hit)')
  })
})
