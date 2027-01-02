// The Agent Loop box: which boxes are its steps, where they sit, the code it
// runs from their numbers, and what that does in tests and load runs.
import { describe, expect, it } from 'vitest'
import {
  addNode,
  changeId,
  connect,
  joinLoop,
  joinProblem,
  leaveLoop,
  moveNodes,
  removeElements,
  setCritic,
  setHandoff,
  setName,
  setParam,
  setToolDetails,
  setStep,
  settleBoxes,
  takeOut,
} from '../../src/engine/design.ts'
import { buildProfileJob } from '../../src/engine/load/job.ts'
import { runProfile } from '../../src/engine/load/profile.ts'
import { VirtualClock } from '../../src/engine/logic/clock.ts'
import { buildJob, codeFor, designOf } from '../../src/engine/logic/job.ts'
import { judge } from '../../src/engine/logic/judge.ts'
import { describeChecks, describeChoices, describePath } from '../../src/engine/logic/path.ts'
import { runLogic } from '../../src/engine/logic/run.ts'
import { handoffsOf, LOOP, loopCode, loopSize, stepsOf } from '../../src/engine/loop.ts'
import { parseProject, type Project } from '../../src/engine/project.ts'
import { NODE_HEIGHT, NODE_WIDTH } from '../../src/engine/size.ts'
import { lineOf, loadHandler } from '../../src/sandbox/compile.ts'
import { loopExample } from '../../src/scenarios/blank/loopExample.ts'
import { scenarioOf } from '../../src/scenarios/index.ts'
import { createBlankProject } from '../../src/scenarios/blank/index.ts'
import { criticExample } from '../../src/scenarios/blank/criticExample.ts'
import { dynamicExample } from '../../src/scenarios/blank/dynamicExample.ts'
import { supervisorExample } from '../../src/scenarios/blank/supervisorExample.ts'
import type { ComponentType } from '../../src/catalog/types.ts'
import type { Call } from '../../src/engine/logic/types.ts'

const host = () => ({
  clock: new VirtualClock(),
  nextTurn: () => new Promise<void>((resolve) => setImmediate(resolve)),
  load: loadHandler,
  lineOf,
})

const nodeOf = (project: Project, id: string) => project.nodes.find((node) => node.id === id)!
const run = (project: Project) => runLogic(buildJob(project, scenarioOf(project)), host())
const order = (project: Project, loop = 'loop') =>
  stepsOf(project.nodes, loop).map(({ step, members }) => [step, members.map((node) => node.id)])

/** An empty loop at 400, 0, behind a gateway, with these boxes off to the side. */
function withBoxes(...types: ComponentType[]): Project {
  let project = createBlankProject()
  project = addNode(project, 'api-gateway', { x: 250, y: 0 }).project
  project = addNode(project, 'agent-loop', { x: 600, y: 0 }).project
  types.forEach((type, i) => {
    project = addNode(project, type, { x: 1200, y: i * 100 }).project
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

function join(project: Project, ...ids: string[]): Project {
  return ids.reduce((so, id) => {
    const joined = joinLoop(so, id, 'loop')
    if (!joined.ok) throw new Error(joined.reason)
    return joined.project
  }, project)
}

const answers = (body: string) => `async function handle(req, send) {
  return { status: 200, body: ${body} }
}`

describe('putting a box in a loop', () => {
  it('gives it the next number, and an arrow from the loop', () => {
    const project = join(withBoxes('tool', 'ai-model'), 'tool', 'ai')

    expect(order(project)).toEqual([
      [1, ['tool']],
      [2, ['ai']],
    ])
    expect(project.edges).toContainEqual({ from: 'loop', to: 'tool' })
    expect(parseProject(project)).toEqual({ ok: true, project })
  })

  it('takes only a tool, an LLM, an agent or a loop', () => {
    const project = withBoxes('database', 'agent-loop')

    expect(joinProblem(project, 'db', 'loop')).toBe(
      'Only a Tool, an LLM, an Agent or another Agent Loop can be a step of an Agent Loop.',
    )
    expect(joinProblem(project, 'users', 'loop')).toMatch(/Only a Tool/)
  })

  it('refuses a box that already leads to the loop', () => {
    const drawn = connect(withBoxes('agent'), 'agent', 'loop')
    const project = drawn.ok ? drawn.project : withBoxes()

    expect(joinProblem(project, 'agent', 'loop')).toBe(
      'Agent already calls Agent Loop, so it can’t be one of its steps too.',
    )
  })

  it('needs no arrows: one drawn from the loop is refused', () => {
    const result = connect(withBoxes('tool'), 'loop', 'tool')

    expect(result).toEqual({
      ok: false,
      reason: 'Drag Tool into Agent Loop instead: its steps need no arrows.',
    })
  })

  it('refuses a file that puts a box in a loop that isn’t there', () => {
    const project = withBoxes('tool')
    nodeOf(project, 'tool').loop = 'nowhere'

    expect(parseProject(project)).toEqual({
      ok: false,
      reason: 'The component "tool" is in a loop that can’t hold it.',
    })
  })
})

describe('the numbers', () => {
  const three = () => join(withBoxes('tool', 'tool', 'tool'), 'tool', 'tool2', 'tool3')

  it('put boxes with the same number together', () => {
    expect(order(setStep(three(), 'tool3', 2))).toEqual([
      [1, ['tool']],
      [2, ['tool2', 'tool3']],
    ])
  })

  it('change the order', () => {
    expect(order(setStep(three(), 'tool', 5))).toEqual([
      [2, ['tool2']],
      [3, ['tool3']],
      [5, ['tool']],
    ])
  })

  it('are whole, from 1 to 99', () => {
    expect(nodeOf(setStep(three(), 'tool', 0), 'tool').step).toBe(1)
    expect(nodeOf(setStep(three(), 'tool', 2.6), 'tool').step).toBe(3)
    expect(nodeOf(setStep(three(), 'tool', 1000), 'tool').step).toBe(99)
    expect(setStep(three(), 'tool', Number.NaN)).toEqual(three())
  })

  it('close up when a box leaves or is deleted', () => {
    const left = leaveLoop(three(), 'tool2')
    const deleted = removeElements(three(), ['tool'], [])

    expect(order(left)).toEqual([
      [1, ['tool']],
      [2, ['tool3']],
    ])
    expect(nodeOf(left, 'tool2')).not.toHaveProperty('loop')
    expect(left.edges).not.toContainEqual({ from: 'loop', to: 'tool2' })
    expect(order(deleted)).toEqual([
      [1, ['tool2']],
      [2, ['tool3']],
    ])
  })
})

describe('where the boxes sit', () => {
  const two = () => join(withBoxes('tool', 'tool'), 'tool', 'tool2')
  const inside = (project: Project, id: string) => {
    const loop = nodeOf(project, 'loop')
    const size = loopSize(project.nodes, 'loop')
    const node = nodeOf(project, id)
    return (
      node.x >= loop.x &&
      node.y >= loop.y &&
      node.x + NODE_WIDTH <= loop.x + size.width &&
      node.y + NODE_HEIGHT <= loop.y + size.height
    )
  }

  it('is one under another inside the loop, in order', () => {
    const project = two()
    const [first, second] = [nodeOf(project, 'tool'), nodeOf(project, 'tool2')]

    expect(inside(project, 'tool')).toBe(true)
    expect(inside(project, 'tool2')).toBe(true)
    expect(second.y).toBeGreaterThan(first.y + NODE_HEIGHT)
    expect(second.x).toBe(first.x)
  })

  it('moves with the loop', () => {
    const before = two()
    const after = moveNodes(before, [{ id: 'loop', x: 700, y: 90 }])

    expect(nodeOf(after, 'tool').x).toBe(nodeOf(before, 'tool').x + 100)
    expect(nodeOf(after, 'tool').y).toBe(nodeOf(before, 'tool').y + 90)
  })

  it('joins a box dropped inside', () => {
    const before = withBoxes('tool')
    const loop = nodeOf(before, 'loop')
    const dragged = moveNodes(before, [{ id: 'tool', x: loop.x + 20, y: loop.y + 50 }])
    const { project, notice } = settleBoxes(dragged, before)

    expect(notice).toBeNull()
    expect(order(project)).toEqual([[1, ['tool']]])
    expect(inside(project, 'tool')).toBe(true)
  })

  it('lets go of a box dragged outside, which stays where it was put', () => {
    const before = two()
    const dragged = moveNodes(before, [{ id: 'tool', x: 1300, y: 400 }])
    const { project } = settleBoxes(dragged, before)

    expect(order(project)).toEqual([[1, ['tool2']]])
    expect(nodeOf(project, 'tool')).toMatchObject({ x: 1300, y: 400 })
  })

  it('puts a box moved within the loop back in its place', () => {
    const before = two()
    const tool = nodeOf(before, 'tool')
    const nudged = moveNodes(before, [{ id: 'tool', x: tool.x + 5, y: tool.y + 5 }])

    expect(settleBoxes(nudged, before).project).toEqual(before)
  })

  it('sends back a box that can’t be a step, and says why', () => {
    const before = withBoxes('database')
    const loop = nodeOf(before, 'loop')
    const dragged = moveNodes(before, [{ id: 'db', x: loop.x + 20, y: loop.y + 40 }])
    const { project, notice } = settleBoxes(dragged, before)

    expect(notice).toBe('Only a Tool, an LLM, an Agent or another Agent Loop can be a step of an Agent Loop.')
    expect(project).toEqual(before)
  })

  it('makes room as the loop grows', () => {
    const below = addNode(withBoxes('tool', 'tool'), 'database', { x: 600, y: 180 }).project
    const project = join(below, 'tool', 'tool2')
    const size = loopSize(project.nodes, 'loop')

    expect(nodeOf(project, 'db').y).toBeGreaterThanOrEqual(nodeOf(project, 'loop').y + size.height)
  })

  it('puts a box taken out below the loop, where it isn’t taken for a step', () => {
    const project = takeOut(two(), 'tool')
    const loop = nodeOf(project, 'loop')

    expect(nodeOf(project, 'tool')).not.toHaveProperty('loop')
    expect(inside(project, 'tool')).toBe(false)
    expect(nodeOf(project, 'tool').y).toBeGreaterThan(loop.y)
    expect(settleBoxes(project, two()).project).toEqual(project)
  })

  it('lets a step go when the loop’s arrow to it is removed', () => {
    const project = removeElements(two(), [], [{ from: 'loop', to: 'tool' }])

    expect(order(project)).toEqual([[1, ['tool2']]])
    expect(nodeOf(project, 'tool')).not.toHaveProperty('loop')
  })

  it('frees the boxes when the loop is deleted', () => {
    const project = removeElements(two(), ['loop'], [])

    expect(nodeOf(project, 'tool')).not.toHaveProperty('loop')
    expect(nodeOf(project, 'tool2')).not.toHaveProperty('step')
  })
})

describe('the code a loop runs', () => {
  /** Three tools, each saying what it was given. */
  function chain() {
    const project = join(withBoxes('tool', 'tool', 'tool'), 'tool', 'tool2', 'tool3')
    nodeOf(project, 'tool').code = answers(`{ first: req.question }`)
    nodeOf(project, 'tool2').code = answers(`{ second: req }`)
    nodeOf(project, 'tool3').code = answers(`{ third: req }`)
    return project
  }

  it('gives the first step the request, and each later one the answer before', async () => {
    const [result] = await run(chain())

    expect(result!.response?.body).toEqual({
      third: { second: { first: 'Where is my order?' } },
    })
    expect(describePath(result!.trace)).toBe(
      'users → gateway → loop → [tool, tool2, tool3]',
    )
  })

  it('follows the numbers', async () => {
    const [result] = await run(setStep(chain(), 'tool', 4))

    expect(result!.trace.calls[0]!.calls[0]!.calls.map((call) => call.component)).toEqual([
      'tool2',
      'tool3',
      'tool',
    ])
  })

  it('runs the same number at the same time, and passes on a list', async () => {
    const project = setStep(chain(), 'tool2', 1)
    for (const id of ['tool', 'tool2']) nodeOf(project, id).params.aws = { workMs: 500 }
    const [result] = await run(project)
    const loop = result!.trace.calls[0]!.calls[0]!
    const [first, second, third] = loop.calls as [Call, Call, Call]

    expect(second.startMs).toBe(first.startMs)
    expect(third.startMs).toBeGreaterThanOrEqual(Math.max(first.endMs, second.endMs))
    expect(loop.endMs).toBeLessThan(1000)
    expect(result!.response?.body).toEqual({
      third: [{ first: 'Where is my order?' }, { second: expect.anything() }],
    })
  })

  it('stops at a step that fails, and says which', async () => {
    const project = chain()
    nodeOf(project, 'tool2').code = `async function handle(req, send) {
  return { status: 404, body: 'no such order' }
}`
    const [result] = await run(project)
    const { response, trace } = result!

    expect(response).toEqual({
      status: 404,
      body: { failed: 'tool2', because: 'no such order' },
    })
    expect(trace.calls[0]!.calls[0]!.calls).toHaveLength(2)
  })

  it('asks the LLM the question, with what the step before returned', async () => {
    const project = join(withBoxes('tool', 'ai-model'), 'tool', 'ai')
    nodeOf(project, 'tool').code = answers(`{ status: 'shipped' }`)
    const code = loopCode(project, 'loop', 'javascript')

    expect(code).toContain("{ role: 'system', content: data }")
    expect(code).toContain("{ role: 'user', content: req.question ?? req }")
    const [result] = await run(project)
    expect(result!.response).toMatchObject({
      status: 200,
      body: { answer: expect.any(String) },
    })
  })

  it('is written from the boxes, whatever the project says', () => {
    const project = chain()
    nodeOf(project, 'loop').code = 'async function handle() { return { status: 500 } }'

    expect(codeFor(nodeOf(project, 'loop'), scenarioOf(project), project)).toBe(
      loopCode(project, 'loop', 'javascript'),
    )
    expect(designOf(project, scenarioOf(project)).nodes).toContainEqual(
      expect.objectContaining({ id: 'loop', code: loopCode(project, 'loop', 'javascript') }),
    )
  })

  it('says so when the loop is empty', async () => {
    const [result] = await run(withBoxes())

    expect(result!.response).toEqual({
      status: 500,
      body: 'This Agent Loop has no boxes in it yet',
    })
  })
})

describe('the worked example', () => {
  it('passes its tests, and is a project that can be read back', async () => {
    const project = loopExample()
    const runs = await run(project)
    const verdicts = scenarioOf(project).tests.map((test, i) => [test.id, judge(test, runs[i]!)])

    expect(verdicts).toEqual([
      ['report', { passed: true, reason: null }],
      ['report-again', { passed: true, reason: null }],
    ])
    expect(parseProject(project).ok).toBe(true)
    expect(order(project).map(([, ids]) => ids)).toEqual([
      ['order-lookup'],
      ['ai'],
      ['pdf-generator', 'send-email'],
    ])
  })

  it('counts the steps that run together as one wait in a load run', async () => {
    const project = loopExample()
    const profile = await runProfile(buildProfileJob(project, scenarioOf(project)), host())
    const gateway = profile[0]!.variants[0]!.root.stages[0]![0]!
    const loop = gateway.stages[0]![0]!

    expect(loop.component).toBe('loop')
    expect(loop.stages.map((stage) => stage.map((visit) => visit.component))).toEqual([
      ['order-lookup'],
      ['ai'],
      ['pdf-generator', 'send-email'],
    ])
  })
})

describe('a loop where the model picks', () => {
  /** An LLM and two tools, each with words the model can pick it by. */
  function dynamic(question = 'Where is my parcel, and is the shirt in stock?') {
    let project = join(withBoxes('ai-model', 'tool', 'tool'), 'ai', 'tool', 'tool2')
    project = setParam(project, 'loop', 'mode', 'dynamic')
    nodeOf(project, 'tool').description = 'Counts the shirts left in stock'
    nodeOf(project, 'tool2').description = 'Finds where a parcel is'
    nodeOf(project, 'tool').code = answers(`{ stock: req.question }`)
    nodeOf(project, 'tool2').code = answers(`{ parcel: req.question }`)
    project.requests[0]!.body = JSON.stringify({ question })
    return project
  }
  const turns = (project: Project, max: number) => setParam(project, 'loop', 'maxTurns', max)
  const called = (run: Awaited<ReturnType<typeof runLogic>>[number]) =>
    run.trace.calls[0]!.calls[0]!.calls.map((call) => call.component)
  const place = (project: Project, id: string) => nodeOf(project, id).y

  it('asks the model each time, and runs what it picks in the order the question says', async () => {
    const [result] = await run(dynamic())

    expect(called(result!)).toEqual(['ai', 'tool2', 'ai', 'tool', 'ai'])
    expect(result!.response).toMatchObject({ status: 200, body: { answer: expect.any(String) } })
    expect(describeChoices(result!.trace)).toEqual([
      'ai picked tool2 (matched “parcel”), then tool (matched “shirt”, “stock”).',
    ])
  })

  it('picks differently for another question', async () => {
    const [stock] = await run(dynamic('Any shirts in stock?'))
    const [neither] = await run(dynamic('Hello there'))

    expect(called(stock!)).toEqual(['ai', 'tool', 'ai'])
    expect(called(neither!)).toEqual(['ai'])
    expect(neither!.response?.status).toBe(200)
  })

  it('gives a picked box the request, and the model what it returned', async () => {
    const project = dynamic()
    const code = loopCode(project, 'loop', 'javascript')

    expect(code).toContain("const tools = ['tool', 'tool2']")
    expect(code).toContain('await send(reply.body.tool, req)')
    expect(code).toContain("messages.push({ role: 'tool', content: result.body })")
    expect(code).toContain('turn <= 5')
  })

  it('gives up after its turns, and says so', async () => {
    const [result] = await run(turns(dynamic(), 2))

    expect(called(result!)).toEqual(['ai', 'tool2', 'ai', 'tool'])
    expect(result!.response).toEqual({
      status: 500,
      body: { failed: 'ai', because: 'No answer after 2 turns' },
    })
  })

  it('stops at a picked box that fails', async () => {
    const project = dynamic()
    nodeOf(project, 'tool2').code = `async function handle(req, send) {
  return { status: 503, body: 'closed' }
}`
    const [result] = await run(project)

    expect(result!.response).toEqual({ status: 503, body: { failed: 'tool2', because: 'closed' } })
  })

  it('runs the numbered boxes first, and tells the model what they returned', async () => {
    const project = setStep(dynamic(), 'tool2', 1)
    const [result] = await run(project)

    expect(called(result!)).toEqual(['tool2', 'ai', 'tool', 'ai'])
    const code = loopCode(project, 'loop', 'javascript')
    expect(code).toContain("const tools = ['tool']")
    expect(code).toContain("{ role: 'system', content: data }")
  })

  it('needs one LLM without a number to do the picking', async () => {
    const none = setStep(dynamic(), 'ai', 1)
    const added = addNode(dynamic(), 'ai-model', { x: 1200, y: 400 }).project
    const both = join(added, 'ai2')

    const [noDecider] = await run(none)
    const [twoDeciders] = await run(both)
    expect(noDecider!.response).toEqual({
      status: 500,
      body: 'This Agent Loop needs an LLM without a number, to do the picking',
    })
    expect(twoDeciders!.response).toEqual({
      status: 500,
      body: 'Only one LLM can pick: give the others a number, or take them out',
    })
    // A second one with a number is just a step that runs first.
    const [fine] = await run(setStep(both, 'ai2', 1))
    expect(fine!.response?.status).toBe(200)
  })

  it('keeps each kind of number when the type is changed', () => {
    const ordered = join(withBoxes('ai-model', 'tool', 'tool'), 'ai', 'tool', 'tool2')
    const picked = setStep(setParam(ordered, 'loop', 'mode', 'dynamic'), 'tool2', 1)
    const back = setParam(picked, 'loop', 'mode', 'sequential')

    expect(nodeOf(picked, 'tool2').first).toBe(1)
    expect(order(back)).toEqual([
      [1, ['ai']],
      [2, ['tool']],
      [3, ['tool2']],
    ])
    expect(nodeOf(setStep(picked, 'tool2', null), 'tool2')).not.toHaveProperty('first')
    expect(leaveLoop(picked, 'tool2').nodes.find((n) => n.id === 'tool2')).not.toHaveProperty(
      'first',
    )
    expect(parseProject(picked)).toEqual({ ok: true, project: picked })
  })

  it('lays out the numbered boxes, then the LLM, then what it picks from', () => {
    const project = setStep(dynamic(), 'tool2', 1)

    expect(place(project, 'tool2')).toBeLessThan(place(project, 'ai'))
    expect(place(project, 'ai')).toBeLessThan(place(project, 'tool'))
  })

  it('has a worked example, where the question decides what runs', async () => {
    const project = dynamicExample()
    const runs = await run(project)
    const scenario = scenarioOf(project)

    expect(scenario.tests.map((test, i) => judge(test, runs[i]!).passed)).toEqual([
      true,
      true,
      true,
      true,
    ])
    expect(describeChoices(runs[0]!.trace)).toEqual([
      'ai picked order-lookup (matched “order”).',
    ])
    expect(describeChoices(runs[2]!.trace)).toEqual([
      'ai picked order-lookup (matched “order”), then stock-check (matched “stock”).',
    ])
    expect(parseProject(project).ok).toBe(true)

    const profile = await runProfile(buildProfileJob(project, scenario), host())
    expect(profile.map((request) => request.error)).toEqual([null, null])
  })

  it('also works run by its numbers, to compare the two', async () => {
    const project = setParam(dynamicExample(), 'loop', 'mode', 'sequential')
    const runs = await run(project)
    const scenario = scenarioOf(project)

    expect(order(project).map(([, ids]) => ids)).toEqual([
      ['customer-lookup', 'order-lookup', 'stock-check'],
      ['ai'],
    ])
    expect(scenario.tests.map((test, i) => judge(test, runs[i]!).passed)).toEqual([
      true,
      true,
      true,
      true,
    ])
  })
})

describe('a loop inside a loop', () => {
  /** An outer loop holding a second loop, which holds a tool. */
  function nested() {
    let project = join(withBoxes('agent-loop', 'tool'), 'loop2')
    const joined = joinLoop(project, 'tool', 'loop2')
    if (!joined.ok) throw new Error(joined.reason)
    project = joined.project
    nodeOf(project, 'tool').code = answers(`{ seen: req.id }`)
    return project
  }
  const at = (project: Project, id: string) => {
    const { x, y } = nodeOf(project, id)
    return { x, y }
  }

  it('is a step like any other, with its own steps inside it', async () => {
    const project = nested()

    expect(order(project)).toEqual([[1, ['loop2']]])
    expect(order(project, 'loop2')).toEqual([[1, ['tool']]])
    expect(parseProject(project)).toEqual({ ok: true, project })
    const [result] = await run(project)
    expect(describePath(result!.trace)).toBe('users → gateway → loop → loop2 → tool')
    expect(result!.response).toEqual({ status: 200, body: { seen: '7' } })
  })

  it('can’t go inside itself, or inside what is inside it', () => {
    const project = nested()

    expect(joinProblem(project, 'loop', 'loop')).toBe('A loop can’t be inside itself.')
    expect(joinProblem(project, 'loop', 'loop2')).toBe(
      'Agent Loop 2 is inside Agent Loop, so Agent Loop can’t go inside it.',
    )
    const knot = {
      ...project,
      nodes: project.nodes.map((node) =>
        node.id === 'loop' ? { ...node, loop: 'loop2', step: 1 } : node,
      ),
    }
    expect(parseProject(knot).ok).toBe(false)
  })

  it('sits inside the outer one, which grows around it and takes it all along', () => {
    const project = nested()
    const [outer, inner] = [at(project, 'loop'), at(project, 'loop2')]

    expect(inner).toEqual({ x: outer.x + LOOP.left, y: outer.y + LOOP.top })
    expect(at(project, 'tool')).toEqual({ x: inner.x + LOOP.left, y: inner.y + LOOP.top })
    const [big, small] = [loopSize(project.nodes, 'loop'), loopSize(project.nodes, 'loop2')]
    expect(big.width).toBe(LOOP.left + small.width + LOOP.right)
    expect(big.height).toBe(LOOP.top + small.height + LOOP.bottom)

    const moved = moveNodes(project, [{ id: 'loop', x: outer.x + 10, y: outer.y + 20 }])
    expect(at(moved, 'tool')).toEqual({ x: inner.x + LOOP.left + 10, y: inner.y + LOOP.top + 20 })
  })

  it('puts loops of the same number side by side', () => {
    let project = join(withBoxes('agent-loop', 'agent-loop'), 'loop2', 'loop3')
    project = setStep(project, 'loop3', 1)

    const [left, right] = [at(project, 'loop2'), at(project, 'loop3')]
    expect(right.y).toBe(left.y)
    expect(right.x).toBe(left.x + loopSize(project.nodes, 'loop2').width + LOOP.beside)
    expect(loopSize(project.nodes, 'loop').width).toBe(
      LOOP.left + right.x - left.x + loopSize(project.nodes, 'loop3').width + LOOP.right,
    )
  })

  it('takes a dragged box into the inner loop, not the outer one', () => {
    const before = addNode(nested(), 'tool', { x: 1600, y: 0 }).project
    const inner = at(before, 'loop2')
    const dragged = moveNodes(before, [{ id: 'tool2', x: inner.x + 30, y: inner.y + 100 }])
    const { project } = settleBoxes(dragged, before)

    expect(nodeOf(project, 'tool2').loop).toBe('loop2')
  })

  it('takes in a loop dragged onto it, and lets it go when dragged out', () => {
    const before = withBoxes('agent-loop')
    const outer = at(before, 'loop')
    const dragged = moveNodes(before, [{ id: 'loop2', x: outer.x + 20, y: outer.y + 60 }])
    const joined = settleBoxes(dragged, before).project
    expect(nodeOf(joined, 'loop2').loop).toBe('loop')

    const away = moveNodes(joined, [{ id: 'loop2', x: 1600, y: 600 }])
    const left = settleBoxes(away, joined).project
    expect(nodeOf(left, 'loop2')).not.toHaveProperty('loop')
    expect(order(left)).toEqual([])
  })

  it('frees what a deleted loop held, and puts it clear of the outer one', () => {
    const project = removeElements(nested(), ['loop2'], [])

    expect(nodeOf(project, 'tool')).not.toHaveProperty('loop')
    const outer = at(project, 'loop')
    expect(at(project, 'tool').y).toBeGreaterThan(outer.y + loopSize(project.nodes, 'loop').height)
  })

  it('takes a box out of the inner loop to below the outer one', () => {
    const project = takeOut(nested(), 'tool')

    expect(nodeOf(project, 'tool')).not.toHaveProperty('loop')
    const outer = at(project, 'loop')
    expect(at(project, 'tool').y).toBeGreaterThan(outer.y + loopSize(project.nodes, 'loop').height)
  })

  it('keeps its boxes when it is named or given another id', () => {
    const named = setName(nested(), 'loop2', 'Orders team')
    expect(named.id).toBe('orders-team')
    expect(nodeOf(named.project, 'tool').loop).toBe('orders-team')
    expect(order(named.project)).toEqual([[1, ['orders-team']]])

    const again = changeId(named.project, 'orders-team', 'team')
    expect(nodeOf(again, 'tool').loop).toBe('team')
    expect(parseProject(again)).toEqual({ ok: true, project: again })
  })
})

describe('a handoff', () => {
  /** A loop whose model picks between a helper that answers itself and a tool. */
  function handing() {
    let project = join(withBoxes('ai-model', 'agent', 'tool'), 'ai', 'agent', 'tool')
    project = setParam(project, 'loop', 'mode', 'dynamic')
    project = setToolDetails(project, 'agent', { description: 'Deals with refunds' })
    project = setToolDetails(project, 'tool', { description: 'Finds a parcel' })
    nodeOf(project, 'agent').code = answers(`{ refund: 'sent' }`)
    nodeOf(project, 'tool').code = answers(`{ parcel: 'shipped' }`)
    project.requests[0]!.body = JSON.stringify({ question: 'Refund and parcel please' })
    return setHandoff(project, 'agent', true)
  }
  const called = (run: Awaited<ReturnType<typeof runLogic>>[number]) =>
    run.trace.calls[0]!.calls[0]!.calls.map((call) => call.component)

  it('ends the loop with that box’s answer, and asks the model no more', async () => {
    const [result] = await run(handing())

    // The tool was never got to: nothing goes back to the model.
    expect(called(result!)).toEqual(['ai', 'agent'])
    expect(result!.response).toEqual({ status: 200, body: { refund: 'sent' } })
    expect(describeChoices(result!.trace, handoffsOf(handing().nodes))).toEqual([
      'ai picked agent (matched “refund”) and handed over to it.',
    ])
  })

  it('is what makes the difference: without it the loop goes on', async () => {
    const [result] = await run(setHandoff(handing(), 'agent', false))

    expect(called(result!)).toEqual(['ai', 'agent', 'ai', 'tool', 'ai'])
    expect(result!.response).toMatchObject({ body: { answer: expect.any(String) } })
  })

  it('is written into the code only when a box has it', () => {
    expect(loopCode(handing(), 'loop', 'javascript')).toContain("const handoffs = ['agent']")
    expect(loopCode(handing(), 'loop', 'python')).toContain("handoffs = ['agent']")
    const without = setHandoff(handing(), 'agent', false)
    expect(loopCode(without, 'loop', 'javascript')).not.toContain('handoffs')
    expect(nodeOf(without, 'agent')).not.toHaveProperty('handoff')
  })

  it('belongs to agents and loops, and counts only where a model picks them', () => {
    expect(setHandoff(handing(), 'tool', true)).toEqual(handing())
    expect(handoffsOf(handing().nodes)).toEqual(new Map([['agent', 'loop']]))
    // In order, or with a number that runs it first, there is nothing to hand over.
    const ordered = setParam(handing(), 'loop', 'mode', 'sequential')
    expect(handoffsOf(ordered.nodes).size).toBe(0)
    expect(handoffsOf(setStep(handing(), 'agent', 1).nodes).size).toBe(0)
    expect(parseProject(handing())).toEqual({ ok: true, project: handing() })
  })
})

describe('the supervisor example', () => {
  const picked = (project: Project, trace: Call) =>
    describeChoices(trace, handoffsOf(project.nodes))

  it('passes each question to the team its description fits', async () => {
    const project = supervisorExample()
    const runs = await run(project)
    const scenario = scenarioOf(project)

    expect(scenario.tests.map((test, i) => judge(test, runs[i]!).passed)).toEqual(
      scenario.tests.map(() => true),
    )
    expect(describePath(runs[0]!.trace)).toBe(
      'users → gateway → supervisor → [ai chat, ' +
        'orders-team → [ai2 chat, order-lookup → db get, ai2 chat], ai chat]',
    )
    expect(describePath(runs[2]!.trace)).toBe(
      'users → gateway → supervisor → [ai chat, ' +
        'refunds-team → [ai3 chat, refund-status → db get, ai3 chat]]',
    )
    expect(picked(project, runs[4]!.trace)).toEqual([
      'ai picked orders-team (matched “order”), then refunds-team (matched “refund”) and handed over to it.',
      'ai2 picked order-lookup (matched “order”).',
      'ai3 picked refund-status (matched “refund”).',
    ])
  })

  it('is a sound design that a load run can follow', async () => {
    const project = supervisorExample()
    expect(parseProject(project).ok).toBe(true)
    const profile = await runProfile(buildProfileJob(project, scenarioOf(project)), host())
    expect(profile.map((request) => request.error)).toEqual([null, null, null])
  })
})

describe('a check that sends a loop round again', () => {
  /** In order: a tool, then a writer, with a second LLM that checks what came out. */
  function checked(rejects = 2) {
    let project = join(withBoxes('tool', 'ai-model', 'ai-model'), 'tool', 'ai', 'ai2')
    nodeOf(project, 'tool').code = answers(`{ order: 'shipped' }`)
    project = setCritic(project, 'loop', 'ai2')
    return setParam(project, 'ai2', 'rejects', rejects)
  }
  const rounds = (project: Project, max: number) => setParam(project, 'loop', 'maxRounds', max)
  const called = (run: Awaited<ReturnType<typeof runLogic>>[number]) =>
    run.trace.calls[0]!.calls[0]!.calls.map((call) => call.component)

  it('is one box of the loop, without a number, under the others', () => {
    const project = checked()

    expect(nodeOf(project, 'ai2').critic).toBe(true)
    expect(nodeOf(project, 'ai2')).not.toHaveProperty('step')
    expect(order(project)).toEqual([
      [1, ['tool']],
      [2, ['ai']],
    ])
    expect(nodeOf(project, 'ai2').y).toBeGreaterThan(nodeOf(project, 'ai').y)
    expect(parseProject(project)).toEqual({ ok: true, project })
  })

  it('is only ever one box, and one that can judge', () => {
    const other = setCritic(checked(), 'loop', 'ai')

    expect(nodeOf(other, 'ai').critic).toBe(true)
    expect(nodeOf(other, 'ai2')).not.toHaveProperty('critic')
    // The one that stops checking is the last step again.
    expect(order(other)).toEqual([
      [1, ['tool']],
      [2, ['ai2']],
    ])
    expect(order(setCritic(checked(), 'loop', null))).toEqual([
      [1, ['tool']],
      [2, ['ai']],
      [3, ['ai2']],
    ])

    const loops = join(withBoxes('agent-loop'), 'loop2')
    expect(setCritic(loops, 'loop', 'loop2')).toBe(loops)
    expect(setCritic(checked(), 'loop', 'gateway')).toEqual(checked())
    expect(setStep(checked(), 'ai2', 1)).toEqual(checked())
    expect(leaveLoop(checked(), 'ai2').nodes.find((n) => n.id === 'ai2')).not.toHaveProperty(
      'critic',
    )
  })

  it('does the whole loop again until it says yes', async () => {
    const [result] = await run(checked(2))

    const round = ['tool', 'ai', 'ai2']
    expect(called(result!)).toEqual([...round, ...round, ...round])
    expect(result!.response).toEqual({ status: 200, body: { answer: expect.any(String) } })
    expect(describeChecks(result!.trace)).toEqual(['ai2 said no 2 times, then yes.'])
  })

  it('can say yes the first time', async () => {
    const [result] = await run(checked(0))

    expect(called(result!)).toEqual(['tool', 'ai', 'ai2'])
    expect(describeChecks(result!.trace)).toEqual(['ai2 said yes the first time.'])
  })

  it('fails the request when the rounds run out', async () => {
    const [result] = await run(rounds(checked(5), 2))

    expect(called(result!)).toHaveLength(6)
    expect(result!.response).toEqual({
      status: 500,
      body: { failed: 'ai2', because: 'Not passed after 2 rounds' },
    })
    expect(describeChecks(result!.trace)).toEqual(['ai2 said no 2 times and never passed it.'])
  })

  it('tells the next round what was wrong', async () => {
    const project = checked(1)
    nodeOf(project, 'tool').code = answers(`{ told: req.feedback ?? null }`)
    const code = loopCode(project, 'loop', 'javascript')
    const [result] = await run(project)
    const writes = result!.trace.calls[0]!.calls[0]!.calls.filter((call) => call.component === 'ai')

    expect(code).toContain('feedback: check.body.because')
    expect(code).toContain("...(req.feedback ? [{ role: 'system', content: req.feedback }] : []),")
    // The second time round, the writer is sent the reason as well.
    expect(writes).toHaveLength(2)
    expect(writes[1]!.tokens).toBeGreaterThan(writes[0]!.tokens!)
  })

  it('may be a tool with code of its own', async () => {
    let project = setCritic(checked(), 'loop', null)
    project = setCritic(project, 'loop', 'tool')
    nodeOf(project, 'tool').code = `async function handle(req) {
  return { status: 200, body: { pass: req.round > 1, because: 'Again' } }
}`
    const [result] = await run(project)

    expect(called(result!)).toEqual(['ai', 'ai2', 'tool', 'ai', 'ai2', 'tool'])
    expect(describeChecks(result!.trace)).toEqual(['tool said no 1 time, then yes.'])
  })

  it('starts a tool off with code that answers the question asked of it', async () => {
    const project = setCritic(checked(), 'loop', 'tool')
    delete nodeOf(project, 'tool').code
    const [result] = await run(project)

    expect(result!.response?.status).toBe(200)
    expect(describeChecks(result!.trace)).toEqual(['tool said yes the first time.'])
    expect(codeFor(nodeOf(project, 'tool'), scenarioOf(project), project)).toContain('pass')
  })

  it('says so when the answer it is given is no yes or no', async () => {
    const project = setCritic(checked(), 'loop', 'tool')
    nodeOf(project, 'tool').code = answers(`'looks fine'`)
    const [result] = await run(project)

    expect(result!.response).toEqual({
      status: 500,
      body: {
        failed: 'tool',
        because: 'A check answers { pass: true } or { pass: false, because }',
      },
    })
  })

  it('checks what a loop that picks came to, and is never picked itself', async () => {
    let project = join(withBoxes('ai-model', 'tool', 'ai-model'), 'ai', 'tool', 'ai2')
    project = setParam(project, 'loop', 'mode', 'dynamic')
    nodeOf(project, 'tool').code = answers(`{ seen: req.id }`)
    project = setParam(setCritic(project, 'loop', 'ai2'), 'ai2', 'rejects', 1)
    const [result] = await run(project)

    expect(loopCode(project, 'loop', 'javascript')).toContain("const tools = ['tool']")
    expect(called(result!)).toEqual(['ai', 'tool', 'ai', 'ai2', 'ai', 'tool', 'ai', 'ai2'])
    expect(result!.response?.status).toBe(200)
  })

  it('doesn’t check an answer that was handed over', async () => {
    let project = join(withBoxes('ai-model', 'agent', 'ai-model'), 'ai', 'agent', 'ai2')
    project = setParam(project, 'loop', 'mode', 'dynamic')
    project = setHandoff(project, 'agent', true)
    nodeOf(project, 'agent').code = answers(`{ done: true }`)
    project = setCritic(project, 'loop', 'ai2')
    const [result] = await run(project)

    expect(called(result!)).toEqual(['ai', 'agent'])
    expect(result!.response).toEqual({ status: 200, body: { done: true } })
  })

  it('needs something to check', async () => {
    const alone = setCritic(join(withBoxes('ai-model'), 'ai'), 'loop', 'ai')
    const [result] = await run(alone)

    expect(result!.response).toEqual({
      status: 500,
      body: 'This Agent Loop has only its check: put in what it should check',
    })
  })

  it('has a worked example', async () => {
    const project = criticExample()
    const runs = await run(project)
    const scenario = scenarioOf(project)

    expect(scenario.tests.map((test, i) => judge(test, runs[i]!).passed)).toEqual(
      scenario.tests.map(() => true),
    )
    expect(describeChecks(runs[0]!.trace)).toEqual(['ai2 said no 2 times, then yes.'])
    expect(parseProject(project).ok).toBe(true)
    const profile = await runProfile(buildProfileJob(project, scenario), host())
    expect(profile.map((request) => request.error)).toEqual([null])
  })
})
