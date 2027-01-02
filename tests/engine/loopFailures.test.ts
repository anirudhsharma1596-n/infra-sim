// Steps of an Agent Loop that fail or run out of time, what the loop does then,
// and steps that a person has to say yes to first.
import { describe, expect, it } from 'vitest'
import {
  addNode,
  connect,
  joinLoop,
  setCritic,
  setParam,
  setRules,
  takeOut,
} from '../../src/engine/design.ts'
import { buildLoadInput, buildProfileJob } from '../../src/engine/load/job.ts'
import { runProfile } from '../../src/engine/load/profile.ts'
import { runLoad } from '../../src/engine/load/run.ts'
import { VirtualClock } from '../../src/engine/logic/clock.ts'
import { buildJob } from '../../src/engine/logic/job.ts'
import { judge } from '../../src/engine/logic/judge.ts'
import { describeApprovals, describeTries } from '../../src/engine/logic/path.ts'
import { runLogic } from '../../src/engine/logic/run.ts'
import { loopCode } from '../../src/engine/loop.ts'
import { parseProject, type Project } from '../../src/engine/project.ts'
import { lineOf, loadHandler } from '../../src/sandbox/compile.ts'
import { approvalExample } from '../../src/scenarios/blank/approvalExample.ts'
import { createBlankProject } from '../../src/scenarios/blank/index.ts'
import { scenarioOf } from '../../src/scenarios/index.ts'
import type { ComponentType } from '../../src/catalog/types.ts'
import type { Call } from '../../src/engine/logic/types.ts'

const host = () => ({
  clock: new VirtualClock(),
  nextTurn: () => new Promise<void>((resolve) => setImmediate(resolve)),
  load: loadHandler,
  lineOf,
})

const nodeOf = (project: Project, id: string) => project.nodes.find((node) => node.id === id)!
const run = async (project: Project) =>
  (await runLogic(buildJob(project, scenarioOf(project)), host()))[0]!

const answers = (body: string, status = 200) => `async function handle(req, send) {
  return { status: ${status}, body: ${body} }
}`

/** Users → gateway → a loop that holds these boxes, each tool answering its name. */
function looped(...types: ComponentType[]): Project {
  let project = createBlankProject()
  project = addNode(project, 'api-gateway', { x: 250, y: 0 }).project
  project = addNode(project, 'agent-loop', { x: 600, y: 0 }).project
  types.forEach((type, i) => {
    const added = addNode(project, type, { x: 1200, y: i * 100 })
    const joined = joinLoop(added.project, added.id, 'loop')
    if (!joined.ok) throw new Error(joined.reason)
    project = joined.project
    if (type === 'tool') nodeOf(project, added.id).code = answers(`{ from: '${added.id}' }`)
  })
  nodeOf(project, 'gateway').code = `async function handle(req, send) {
  return await send('loop', req)
}`
  for (const [from, to] of [
    ['users', 'gateway'],
    ['gateway', 'loop'],
  ] as const) {
    const joined = connect(project, from, to)
    if (joined.ok) project = joined.project
  }
  return project
}

const calls = (call: Call): Call[] => [call, ...call.calls.flatMap(calls)]
/** The loop's own calls, by box and status. */
const steps = (trace: Call) =>
  calls(trace)
    .find((call) => call.component === 'loop')!
    .calls.map((call) => `${call.component} ${call.status}`)

describe('a step that fails', () => {
  const failing = (times = 1) => setParam(looped('tool', 'tool'), 'tool', 'failsFirst', times)

  it('stops the loop, which says which step it was', async () => {
    const result = await run(failing())

    expect(result.response?.status).toBe(503)
    expect(result.response?.body).toMatchObject({ failed: 'tool' })
    expect(steps(result.trace)).toEqual(['tool 503'])
    expect(describeTries(result.trace)).toEqual(['tool failed 1 time.'])
  })

  it('is tried again when it has more tries', async () => {
    const project = setRules(failing(2), 'tool', { tries: 3 })
    const result = await run(project)

    expect(result.response?.status).toBe(200)
    expect(steps(result.trace)).toEqual(['tool 503', 'tool 503', 'tool 200', 'tool2 200'])
    expect(describeTries(result.trace)).toEqual(['tool failed 2 times, then worked.'])
    // The box that was asked again is marked, which load runs count.
    const asked = calls(result.trace).filter((call) => call.component === 'tool')
    expect(asked.map((call) => !!call.repeat)).toEqual([false, true, true])
  })

  it('stops the loop once the tries run out', async () => {
    const result = await run(setRules(failing(5), 'tool', { tries: 2 }))

    expect(result.response?.status).toBe(503)
    expect(steps(result.trace)).toEqual(['tool 503', 'tool 503'])
  })

  it('may be carried on without: the next step is told what failed', async () => {
    const project = setRules(failing(), 'tool', { goOn: true })
    nodeOf(project, 'tool2').code = answers(`{ given: req }`)
    const result = await run(project)

    expect(result.response?.status).toBe(200)
    expect(result.response?.body).toMatchObject({ given: { failed: 'tool' } })
  })

  it('isn’t tried again after a plain no, such as 404', async () => {
    const project = setRules(looped('tool'), 'tool', { tries: 3 })
    nodeOf(project, 'tool').code = answers(`'nothing there'`, 404)
    const result = await run(project)

    expect(steps(result.trace)).toEqual(['tool 404'])
  })

  it('works for steps that run at the same time', async () => {
    let project = setRules(failing(), 'tool', { tries: 2 })
    project = setRules(project, 'tool2', { goOn: true })
    project = setParam(project, 'tool2', 'failsFirst', 1)
    nodeOf(project, 'tool2').step = 1
    const result = await run(project)

    expect(result.response?.status).toBe(200)
    expect(result.response?.body).toMatchObject([
      { from: 'tool' },
      { failed: 'tool2' },
    ])
  })

  it('fails by chance when so set, the same way each run', async () => {
    const project = setParam(looped('tool'), 'tool', 'failPct', 100)

    expect((await run(project)).response?.status).toBe(503)
  })

  it('can be the LLM, which is tried again too', async () => {
    let project = setParam(looped('ai-model'), 'ai', 'failsFirst', 1)
    project = setRules(project, 'ai', { tries: 2 })
    const result = await run(project)

    expect(result.response?.status).toBe(200)
    expect(steps(result.trace)).toEqual(['ai 503', 'ai 200'])
  })

  it('leaves the code of a loop with no such rules as it was', () => {
    const code = loopCode(looped('tool', 'tool'), 'loop', 'javascript')

    expect(code).not.toContain('tried')
    expect(code).not.toContain('without')
  })
})

describe('a step that runs out of time', () => {
  const slow = (seconds: number) => {
    const project = setParam(looped('tool'), 'tool', 'workMs', 5000)
    return setParam(project, 'tool', 'timeoutS', seconds)
  }

  it('is stopped, and the loop is told 504', async () => {
    const result = await run(slow(2))

    expect(result.response?.status).toBe(504)
    expect(result.response?.body).toMatchObject({ failed: 'tool' })
    expect(steps(result.trace)).toEqual(['tool 504'])
    expect(describeTries(result.trace)).toEqual(['tool ran out of time 1 time.'])
    // It stopped at its limit, not when the work would have ended.
    expect(result.timeMs).toBeLessThan(3000)
  })

  it('finishes when it has the time', async () => {
    expect((await run(slow(6))).response?.status).toBe(200)
  })

  it('stops a loop whose steps add up to more than its own limit', async () => {
    const project = setParam(slow(6), 'loop', 'timeoutS', 3)
    const result = await run(project)

    expect(result.response?.status).toBe(504)
  })
})

describe('a model that picks', () => {
  function picking(): Project {
    let project = looped('ai-model', 'tool', 'tool')
    project = setParam(project, 'loop', 'mode', 'dynamic')
    project = setParam(project, 'ai', 'toolCalls', 2)
    return project
  }

  it('stops when a picked box fails', async () => {
    const result = await run(setParam(picking(), 'tool', 'failsFirst', 1))

    expect(result.response?.status).toBe(503)
    expect(steps(result.trace)).toEqual(['ai 200', 'tool 503'])
  })

  it('is told, and carries on, where the box allows it', async () => {
    let project = setParam(picking(), 'tool', 'failsFirst', 1)
    project = setRules(project, 'tool', { goOn: true })
    const result = await run(project)

    expect(result.response?.status).toBe(200)
    expect(steps(result.trace)).toEqual(['ai 200', 'tool 503', 'ai 200', 'tool2 200', 'ai 200'])
    expect(result.response?.body).toMatchObject({
      answer: expect.stringContaining('I couldn’t use tool'),
    })
  })

  it('tries a picked box again', async () => {
    let project = setParam(picking(), 'tool', 'failsFirst', 1)
    project = setRules(project, 'tool', { tries: 2 })
    const result = await run(project)

    expect(result.response?.status).toBe(200)
    expect(steps(result.trace).slice(0, 3)).toEqual(['ai 200', 'tool 503', 'tool 200'])
  })
})

describe('a step that a person says yes to first', () => {
  const guarded = (answer: 'yes' | 'no' = 'yes') =>
    setRules(looped('tool', 'tool'), 'tool2', { approval: answer })

  it('answers the user 202 at once, and carries on after the yes', async () => {
    const result = await run(guarded())

    expect(result.response).toEqual({
      status: 202,
      body: { waitingForApproval: ['tool2'] },
    })
    expect(result.later).toEqual({ status: 200, body: { from: 'tool2' } })
    expect(steps(result.trace)).toEqual(['tool 200', 'tool2 200'])
    expect(describeApprovals(result.trace)).toEqual([
      'A person was asked before tool2 ran, and said yes.',
    ])
    const marked = calls(result.trace).filter((call) => call.after)
    expect(marked.map((call) => call.component)).toEqual(['tool2'])
  })

  it('doesn’t run it after a no', async () => {
    const result = await run(guarded('no'))

    expect(result.response?.status).toBe(202)
    expect(result.later).toEqual({
      status: 403,
      body: { failed: 'tool2', because: 'A person said no' },
    })
    expect(describeApprovals(result.trace)).toEqual([
      'A person was asked before tool2 ran, and said no, so it didn’t run.',
    ])
  })

  it('may be carried on without after a no', async () => {
    const result = await run(setRules(guarded('no'), 'tool2', { goOn: true }))

    expect(result.later?.status).toBe(200)
  })

  it('tells the model of a no, which carries on', async () => {
    let project = looped('ai-model', 'tool')
    project = setParam(project, 'loop', 'mode', 'dynamic')
    project = setRules(project, 'tool', { approval: 'no' })
    const result = await run(project)

    expect(result.later?.status).toBe(200)
    expect(result.later?.body).toMatchObject({
      answer: expect.stringContaining('I couldn’t use tool'),
    })
  })

  it('isn’t asked again when the same thing is tried again', async () => {
    let project = setParam(guarded(), 'tool2', 'failsFirst', 1)
    project = setRules(project, 'tool2', { tries: 2, approval: 'yes' })
    const result = await run(project)
    const asked = calls(result.trace).filter((call) => call.approval)

    expect(asked).toHaveLength(1)
    expect(result.later?.status).toBe(200)
  })

  it('works in a loop inside a loop', async () => {
    let project = looped('agent-loop')
    const added = addNode(project, 'tool', { x: 0, y: 0 })
    const joined = joinLoop(added.project, added.id, 'loop2')
    project = joined.ok ? joined.project : project
    nodeOf(project, 'tool').code = answers(`{ done: true }`)
    project = setRules(project, 'tool', { approval: 'yes' })
    const result = await run(project)

    expect(result.response?.status).toBe(202)
    expect(result.later).toEqual({ status: 200, body: { done: true } })
  })

  it('is forgotten when the box leaves the loop, as the other rules are', () => {
    const project = setRules(guarded(), 'tool2', { tries: 2, goOn: true })
    const left = nodeOf(takeOut(project, 'tool2'), 'tool2')

    expect(left).not.toHaveProperty('approval')
    expect(left).not.toHaveProperty('tries')
    expect(left).not.toHaveProperty('goOn')
  })

  it('can’t be the check, which keeps only its tries', () => {
    const project = setCritic(guarded(), 'loop', 'tool2')

    expect(nodeOf(project, 'tool2')).not.toHaveProperty('approval')
    expect(setRules(project, 'tool2', { approval: 'yes', goOn: true })).toBe(project)
    expect(setRules(project, 'tool2', { tries: 2 })).not.toBe(project)
  })

  it('is kept in a saved file', () => {
    const project = setRules(guarded('no'), 'tool2', { tries: 3, goOn: true })

    expect(parseProject(project)).toEqual({ ok: true, project })
  })
})

describe('load runs', () => {
  const profileOf = async (project: Project) =>
    (await runProfile(buildProfileJob(project, scenarioOf(project)), host()))[0]!

  it('finds a path for each way a step can go', async () => {
    let project = setParam(looped('tool'), 'tool', 'failPct', 20)
    project = setRules(project, 'tool', { tries: 2 })
    const profile = await profileOf(project)
    // Leaving out the paths where something is too full to take the call.
    const open = profile.variants.filter((variant) =>
      variant.decisions.every((decision) => decision.kind !== 'call' || decision.ok),
    )
    const chances = open.flatMap((variant) =>
      variant.decisions.filter((decision) => decision.kind === 'chance'),
    )

    // Works first time, works second time, fails twice.
    expect(open.map((variant) => variant.ok).sort()).toEqual([false, true, true])
    expect(chances[0]).toMatchObject({ what: 'fails', often: 0.2 })
    expect(profile.error).toBeNull()
  })

  it('marks what runs after the user has their answer', async () => {
    const profile = await profileOf(setRules(looped('tool', 'tool'), 'tool2', { approval: 'yes' }))
    const loop = profile.variants[0]!.root.stages[0]![0]!.stages[0]![0]!

    expect(loop.stages.flat().map((visit) => [visit.component, !!visit.after])).toEqual([
      ['tool', false],
      ['tool2', true],
    ])
    expect(profile.variants[0]!.ok).toBe(true)
  })

  it('leaves out a box that a person said no to', async () => {
    const project = setRules(looped('tool', 'tool'), 'tool2', { approval: 'no', goOn: true })
    const profile = await profileOf(project)
    const loop = profile.variants[0]!.root.stages[0]![0]!.stages[0]![0]!

    expect(loop.stages.flat().map((visit) => visit.component)).toEqual(['tool'])
  })
})

describe('what a load run makes of them', () => {
  const loadOf = async (project: Project) => {
    const scenario = scenarioOf(project)
    const profiles = await runProfile(buildProfileJob(project, scenario), host())
    return runLoad(buildLoadInput(project, scenario, profiles))
  }
  /** A quiet run, so that nothing is turned away for being full. */
  const quiet = (project: Project): Project => ({
    ...project,
    traffic: { ...project.traffic, rps: 20, durationS: 20 },
  })
  const errors = async (project: Project) => (await loadOf(quiet(project))).summary.errorRate

  it('fails fewer requests when a step that fails by chance has more tries', async () => {
    const flaky = setParam(looped('tool'), 'tool', 'failPct', 50)

    expect(await errors(flaky)).toBeCloseTo(0.5, 1)
    expect(await errors(setRules(flaky, 'tool', { tries: 3 }))).toBeCloseTo(0.125, 2)
    expect(await errors(setRules(flaky, 'tool', { goOn: true }))).toBe(0)
  })

  it('fails nothing when a handled step is one that ran out of time', async () => {
    let project = setParam(looped('tool', 'tool'), 'tool', 'workMs', 5000)
    project = setParam(project, 'tool', 'timeoutS', 2)

    expect(await errors(project)).toBe(1)
    expect(await errors(setRules(project, 'tool', { goOn: true }))).toBe(0)
  })

  it('doesn’t keep the user waiting for what runs after a person’s yes', async () => {
    const slow = setParam(looped('tool', 'tool'), 'tool2', 'workMs', 4000)
    const waited = await loadOf(quiet(slow))
    const asked = await loadOf(quiet(setRules(slow, 'tool2', { approval: 'yes' })))

    expect(waited.summary.p99Ms!).toBeGreaterThan(4000)
    expect(asked.summary.p99Ms!).toBeLessThan(1000)
    expect(asked.summary.errorRate).toBe(0)
    // It is done all the same, and paid for.
    expect(asked.cost!.totalUsd).toBeCloseTo(waited.cost!.totalUsd, 0)
  })
})

describe('the worked example', () => {
  it('looks an order up at the second try, and refunds it once a person says yes', async () => {
    const project = approvalExample()
    const scenario = scenarioOf(project)
    const result = await run(project)

    expect(judge(scenario.tests[0]!, result).passed).toBe(true)
    expect(describeTries(result.trace)).toEqual(['order-lookup failed 1 time, then worked.'])
    expect(describeApprovals(result.trace)).toEqual([
      'A person was asked before refund ran, and said yes.',
    ])
    expect(result.later?.status).toBe(200)
    expect(result.error).toBeNull()
    expect(parseProject(project).ok).toBe(true)
    const profile = await runProfile(buildProfileJob(project, scenario), host())
    expect(profile.map((request) => request.error)).toEqual([null])
  })

  it('also works with the model picking, told of a no', async () => {
    let project = setParam(approvalExample(), 'loop', 'mode', 'dynamic')
    const yes = await run(project)
    expect(describeApprovals(yes.trace)).toHaveLength(1)
    expect(yes.later?.status).toBe(200)

    project = setRules(project, 'refund', { approval: 'no' })
    const no = await run(project)
    expect(no.later?.status).toBe(200)
    expect(no.later?.body).toMatchObject({
      answer: expect.stringContaining('I couldn’t use refund'),
    })
  })
})

describe('tries, in a load run', () => {
  it('counts the box that was tried again, not what it reached only once', async () => {
    const project = approvalExample()
    const profile = await runProfile(buildProfileJob(project, scenarioOf(project)), host())
    const loop = profile[0]!.variants[0]!.root.stages[0]![0]!.stages[0]![0]!
    const lookups = loop.stages.flat().filter((visit) => visit.component === 'order-lookup')

    expect(lookups.map((visit) => !!visit.repeat)).toEqual([false, true])
    // The first try failed before it asked the database, so that is asked once.
    expect(lookups[1]!.stages.flat().map((visit) => !!visit.repeat)).toEqual([false])
  })
})
