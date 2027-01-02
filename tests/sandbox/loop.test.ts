// The code an Agent Loop writes behaves the same in JavaScript and in Python.
import { beforeAll, describe, expect, it } from 'vitest'
import { VirtualClock } from '../../src/engine/logic/clock.ts'
import { buildJob } from '../../src/engine/logic/job.ts'
import { describePath } from '../../src/engine/logic/path.ts'
import { runLogic } from '../../src/engine/logic/run.ts'
import type { Language, Project } from '../../src/engine/project.ts'
import { lineOf, loadHandler } from '../../src/sandbox/compile.ts'
import { createPython, type PythonRuntime } from '../../src/sandbox/python.ts'
import { criticExample } from '../../src/scenarios/blank/criticExample.ts'
import { dynamicExample } from '../../src/scenarios/blank/dynamicExample.ts'
import { loopExample } from '../../src/scenarios/blank/loopExample.ts'
import { supervisorExample } from '../../src/scenarios/blank/supervisorExample.ts'
import { scenarioOf } from '../../src/scenarios/index.ts'
import { loadPythonForTests } from './micropython.ts'
import { setParam, setRules } from '../../src/engine/design.ts'
import { approvalExample } from '../../src/scenarios/blank/approvalExample.ts'

let python: PythonRuntime

beforeAll(async () => {
  python = createPython(await loadPythonForTests(), 1)
})

async function run(project: Project, language: Language) {
  const written = { ...project, language }
  const [first] = await runLogic(buildJob(written, scenarioOf(written)), {
    clock: new VirtualClock(),
    nextTurn: () => new Promise<void>((resolve) => setImmediate(resolve)),
    load: language === 'python' ? python.loadHandler : loadHandler,
    lineOf,
  })
  const { error, response, later, trace, timeMs } = first!
  return { error, response, later, path: describePath(trace), timeMs }
}

const both = async (project: Project) => [
  await run(project, 'javascript'),
  await run(project, 'python'),
]

describe('an Agent Loop in Python', () => {
  it('runs the worked example as it does in JavaScript', async () => {
    const [js, py] = await both(loopExample())

    expect(js!.error).toBeNull()
    expect(py).toEqual(js)
    expect(js!.path).toContain('[order-lookup → db get, ai chat, pdf-generator, send-email → mail')
  })

  it('stops at the same step, with the same answer', async () => {
    const project = loopExample()
    // No such order, so the first step answers 404.
    project.records = '{}'
    const [js, py] = await both(project)

    expect(js!.response).toEqual({
      status: 404,
      body: { failed: 'order-lookup', because: null },
    })
    expect(py).toEqual(js)
  })

  it('passes the request on when a model is the first step', async () => {
    const project = loopExample()
    const lookup = project.nodes.find((node) => node.id === 'order-lookup')!
    delete lookup.loop
    project.edges = project.edges.filter((edge) => edge.to !== 'order-lookup')
    const [js, py] = await both(project)

    expect(js!.response?.status).toBe(200)
    expect(py).toEqual(js)
  })

  it('says so when the loop is empty', async () => {
    const project = loopExample()
    for (const node of project.nodes) delete node.loop
    project.edges = project.edges.filter((edge) => edge.from !== 'loop')
    const [js, py] = await both(project)

    expect(js!.response?.status).toBe(500)
    expect(py).toEqual(js)
  })
})

describe('a loop whose model picks, in Python', () => {
  /** The example, asking about the order and the stock, which takes three turns. */
  function asking(maxTurns = 5) {
    const project = dynamicExample()
    project.requests = [project.requests[1]!]
    project.nodes.find((node) => node.id === 'loop')!.params.aws.maxTurns = maxTurns
    return project
  }

  it('picks the same boxes in the same order', async () => {
    const [js, py] = await both(asking())

    expect(js!.error).toBeNull()
    expect(py).toEqual(js)
    expect(js!.response?.status).toBe(200)
    expect(js!.path).toContain(
      '[customer-lookup → db get, ai chat, order-lookup → db get, ai chat, stock-check → db get, ai chat]',
    )
  })

  it('gives up after the same number of turns', async () => {
    const [js, py] = await both(asking(1))

    expect(js!.response).toEqual({
      status: 500,
      body: { failed: 'ai', because: 'No answer after 1 turn' },
    })
    expect(py).toEqual(js)
  })

  it('says the same when no LLM is left to pick', async () => {
    const project = asking()
    project.nodes.find((node) => node.id === 'ai')!.first = 2
    const [js, py] = await both(project)

    expect(js!.response?.status).toBe(500)
    expect(py).toEqual(js)
  })
})

describe('a supervisor with two teams, in Python', () => {
  /** Both questions at once: one team reports back, the other is handed the user. */
  function asking() {
    const project = supervisorExample()
    project.requests = [project.requests[2]!]
    return project
  }

  it('runs the same teams and hands over at the same point', async () => {
    const [js, py] = await both(asking())

    expect(js!.error).toBeNull()
    expect(py).toEqual(js)
    expect(js!.response?.status).toBe(200)
    expect(js!.path).toContain('refunds-team → [ai3 chat, refund-status → db get, ai3 chat]]')
  })
})

describe('a check, in Python', () => {
  const checked = (rejects: number) => {
    const project = criticExample()
    project.nodes.find((node) => node.id === 'ai2')!.params.aws.rejects = rejects
    return project
  }

  it('goes round as often as in JavaScript', async () => {
    const [js, py] = await both(checked(2))

    expect(js!.error).toBeNull()
    expect(py).toEqual(js)
    expect(js!.response?.status).toBe(200)
    expect(js!.path.match(/ai2 judge/g)).toHaveLength(3)
  })

  it('gives up at the same round', async () => {
    const [js, py] = await both(checked(9))

    expect(js!.response).toEqual({
      status: 500,
      body: { failed: 'ai2', because: 'Not passed after 3 rounds' },
    })
    expect(py).toEqual(js)
  })

  it('does the same where the model picks and a box is handed the user', async () => {
    const project = supervisorExample()
    const nodes = project.nodes
    const add = (id: string, loop: string) =>
      nodes.push({ id, type: 'ai-model', x: 0, y: 0, loop, critic: true, params: { aws: {}, azure: {} } })
    add('ai4', 'supervisor')
    project.edges.push({ from: 'supervisor', to: 'ai4' })
    // The first request is checked; the second is handed over, so it isn't.
    for (const request of [project.requests[0]!, project.requests[1]!]) {
      const [js, py] = await both({ ...project, requests: [request] })

      expect(js!.error).toBeNull()
      expect(py).toEqual(js)
    }
    const [checkedRun] = await both({ ...project, requests: [project.requests[0]!] })
    expect(checkedRun!.path).toContain('ai4 judge')
    const [handedRun] = await both({ ...project, requests: [project.requests[1]!] })
    expect(handedRun!.path).not.toContain('ai4 judge')
  })
})

describe('failures and approval, in Python', () => {
  it('tries again, waits for a person and carries on as JavaScript does', async () => {
    const [js, py] = await both(approvalExample())

    expect(js!.error).toBeNull()
    expect(py).toEqual(js)
    expect(js!.response?.status).toBe(202)
    expect(js!.later?.status).toBe(200)
    expect(js!.path).toContain('order-lookup (503)')
  })

  it('does without a step, alone or beside another', async () => {
    let project = setRules(approvalExample(), 'order-lookup', { tries: 1, goOn: true })
    const [js, py] = await both(project)
    expect(py).toEqual(js)
    expect(js!.error).toBeNull()

    // The same number for two steps runs them together.
    project.nodes.find((node) => node.id === 'refund')!.step = 1
    project = setRules(project, 'order-lookup', { tries: 2 })
    project = setRules(project, 'refund', { approval: 'no', goOn: true })
    const [together, inPython] = await both(project)

    expect(together!.error).toBeNull()
    expect(inPython).toEqual(together)
    expect(together!.later?.status).toBe(200)
  })

  it('stops at the same step', async () => {
    const project = setRules(approvalExample(), 'refund', { approval: 'no' })
    const [js, py] = await both(project)

    expect(js!.later).toEqual({
      status: 403,
      body: { failed: 'refund', because: 'A person said no' },
    })
    expect(py).toEqual(js)
  })

  it('tells a model that picks, and tries its boxes again', async () => {
    let project = setParam(approvalExample(), 'loop', 'mode', 'dynamic')
    project = setRules(project, 'ai', { tries: 2 })
    project = setParam(project, 'ai', 'failsFirst', 1)
    project = setRules(project, 'refund', { approval: 'no', tries: 2 })
    const [js, py] = await both(project)

    expect(js!.error).toBeNull()
    expect(py).toEqual(js)
    expect(js!.later?.body).toMatchObject({
      answer: expect.stringContaining('I couldn’t use refund'),
    })
  })
})
