// The Python starters and answers do what the JavaScript ones do.
import { beforeAll, describe, expect, it } from 'vitest'
import { labs, type LabId } from '../../src/engine/labs/index.ts'
import { runLab } from '../../src/engine/labs/types.ts'
import { buildProfileJob } from '../../src/engine/load/job.ts'
import { tryPolicies } from '../../src/engine/load/policy.ts'
import { runProfile } from '../../src/engine/load/profile.ts'
import { VirtualClock } from '../../src/engine/logic/clock.ts'
import { buildJob } from '../../src/engine/logic/job.ts'
import { judge } from '../../src/engine/logic/judge.ts'
import { runLogic } from '../../src/engine/logic/run.ts'
import type { LogicHost, RequestRun, Scenario } from '../../src/engine/logic/types.ts'
import type { Project } from '../../src/engine/project.ts'
import { pythonSolution as balancer } from '../../src/labs/balancer/python.ts'
import { pythonSolution as bloom } from '../../src/labs/bloom/python.ts'
import { pythonSolution as cache } from '../../src/labs/cache/python.ts'
import { pythonSolution as dpo } from '../../src/labs/dpo/python.ts'
import { pythonSolution as hashing } from '../../src/labs/hashing/python.ts'
import { pythonStarters, starters } from '../../src/labs/index.ts'
import { pythonSolution as limiter } from '../../src/labs/limiter/python.ts'
import { pythonSolution as pool } from '../../src/labs/pool/python.ts'
import { pythonSolution as rlhf } from '../../src/labs/rlhf/python.ts'
import { pythonSolution as sft } from '../../src/labs/sft/python.ts'
import { pythonSolution as topK } from '../../src/labs/topk/python.ts'
import { pythonSolution as trie } from '../../src/labs/trie/python.ts'
import { lineOf, loadHandler, loadLab } from '../../src/sandbox/compile.ts'
import { createPython, type PythonRuntime } from '../../src/sandbox/python.ts'
import { exampleProject } from '../../src/scenarios/blank/example.ts'
import { blankScenario } from '../../src/scenarios/blank/index.ts'
import { chatbot } from '../../src/scenarios/chatbot/index.ts'
import { referenceProject as chatbotProject } from '../../src/scenarios/chatbot/solution.ts'
import { shop } from '../../src/scenarios/ecommerce/index.ts'
import { orders } from '../../src/scenarios/orders/index.ts'
import { referenceProject as ordersProject } from '../../src/scenarios/orders/solution.ts'
import { referenceProject as shopProject } from '../../src/scenarios/ecommerce/solution.ts'
import { shortener } from '../../src/scenarios/shortener/index.ts'
import { referenceProject as shortenerProject } from '../../src/scenarios/shortener/solution.ts'
import { streaming } from '../../src/scenarios/streaming/index.ts'
import { referenceProject } from '../../src/scenarios/streaming/solution.ts'
import { clicks } from '../../src/scenarios/clicks/index.ts'
import { referenceProject as clicksProject } from '../../src/scenarios/clicks/solution.ts'
import { livechat } from '../../src/scenarios/livechat/index.ts'
import { referenceProject as livechatProject } from '../../src/scenarios/livechat/solution.ts'
import { payments } from '../../src/scenarios/payments/index.ts'
import { referenceProject as paymentsProject } from '../../src/scenarios/payments/solution.ts'
import { tickets } from '../../src/scenarios/tickets/index.ts'
import { referenceProject as ticketsProject } from '../../src/scenarios/tickets/solution.ts'
import { loadPythonForTests } from './micropython.ts'

let python: PythonRuntime

beforeAll(async () => {
  python = createPython(await loadPythonForTests(), 1)
})

const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve))

const hostFor = (project: Project): LogicHost => ({
  clock: new VirtualClock(),
  nextTurn,
  load: project.language === 'python' ? python.loadHandler : loadHandler,
  lineOf,
})

const run = (project: Project, scenario: Scenario) =>
  runLogic(buildJob(project, scenario), hostFor(project))

const inPython = (project: Project): Project => ({ ...project, language: 'python' })

/** What crossed, as a value. Text cut short can't be read back, so all of it is alike. */
function crossed(data: string): unknown {
  if (data.endsWith('…')) return 'cut short'
  try {
    return JSON.parse(data) as unknown
  } catch {
    return data
  }
}

// MicroPython doesn't keep a dict's order, so the text of what crossed differs.
const asValues = (runs: RequestRun[]): unknown[] =>
  runs.map((run) => ({
    ...run,
    moves: run.moves?.map((move) => ({ ...move, data: crossed(move.data) })),
    ...(run.others && { others: asValues(run.others) }),
  }))

function untouched(project: Project): Project {
  return {
    ...project,
    nodes: project.nodes.map((node) => {
      const copy = { ...node }
      delete copy.code
      delete copy.python
      return copy
    }),
  }
}

const example = exampleProject()
const challenges: [string, Scenario, () => Project][] = [
  ['streaming', streaming, referenceProject],
  ['shortener', shortener, shortenerProject],
  ['shop', shop, shopProject],
  ['orders', orders, ordersProject],
  ['tickets', tickets, ticketsProject],
  ['payments', payments, paymentsProject],
  ['clicks', clicks, clicksProject],
  ['livechat', livechat, livechatProject],
  ['chatbot', chatbot, chatbotProject],
  ['blank', blankScenario(example), exampleProject],
]

describe.each(challenges)('%s in Python', (_, scenario, make) => {
  it('passes every test with the worked answer, just as in JavaScript', async () => {
    const inJavaScript = await run(make(), scenario)
    const runs = await run(inPython(make()), scenario)
    expect(runs.map((result) => result.error)).toEqual(runs.map(() => null))
    expect(scenario.tests.filter((test, i) => !judge(test, runs[i]!).passed)).toEqual([])
    // The same answers by the same paths in the same time.
    expect(asValues(runs)).toEqual(asValues(inJavaScript))
  })

  it('starts where the JavaScript starting code does', async () => {
    const inJavaScript = await run(untouched(make()), scenario)
    const runs = await run(inPython(untouched(make())), scenario)
    expect(asValues(runs)).toEqual(asValues(inJavaScript))
  })
})

describe.each(challenges.slice(0, 9))('a load profile of %s in Python', (_, scenario, make) => {
  it('finds the same paths as in JavaScript', async () => {
    const profile = (project: Project) =>
      runProfile(buildProfileJob(project, scenario), hostFor(project))
    expect(await profile(inPython(make()))).toEqual(await profile(make()))
  })
})

describe('a cache running your Python', () => {
  it('is tried on the same keys as your JavaScript would be', async () => {
    const own = (): Project => {
      const project = referenceProject()
      const node = project.nodes.find((other) => other.id === 'cache')!
      node.params.aws = { ...node.params.aws, eviction: 'own' }
      return project
    }
    const tried = async (project: Project) => {
      const job = buildProfileJob(project, streaming)
      const profiles = await runProfile(job, hostFor(project))
      return tryPolicies(job, profiles, {
        load: project.language === 'python' ? python.loadLab : loadLab,
        lineOf: (error) => lineOf(error, 'lab'),
      })
    }
    // The least recently used cache from the lab, in each language.
    const javascript = own()
    const { solution } = await import('../../src/labs/cache/solution.ts')
    javascript.nodes.find((node) => node.id === 'cache')!.code = solution
    const project = inPython(own())
    project.nodes.find((node) => node.id === 'cache')!.python = cache
    expect(await tried(project)).toEqual(await tried(javascript))
  }, 20_000)
})

const answers: Record<LabId, string> = {
  'consistent-hashing': hashing,
  'cache-eviction': cache,
  'rate-limiter': limiter,
  'load-balancing': balancer,
  'thread-pool': pool,
  'bloom-filter': bloom,
  autocomplete: trie,
  'top-k': topK,
  sft,
  dpo,
  rlhf,
}

describe.each(Object.keys(labs) as LabId[])('the %s lab in Python', (id) => {
  const lab = labs[id]
  const take = (code: string, language: 'javascript' | 'python') => {
    const result = runLab(lab, code, {
      load: language === 'python' ? python.loadLab : loadLab,
      lineOf: (error) => lineOf(error, 'lab'),
    })
    expect(result.error).toBeNull()
    return lab.judge(result.answers)!
  }

  it('passes every test with the worked answer', () => {
    const { tests } = take(answers[id], 'python')
    expect(tests.filter((test) => !test.passed)).toEqual([])
  })

  it('starts out passing and failing what the JavaScript starter does', () => {
    const verdicts = (code: string, language: 'javascript' | 'python') =>
      take(code, language).tests.map(({ name, passed }) => ({ name, passed }))
    expect(verdicts(pythonStarters[id], 'python')).toEqual(verdicts(starters[id], 'javascript'))
  })
})

describe('what the Bloom filter lab sees of Python', () => {
  it('is the same bits as of JavaScript', async () => {
    const { solution } = await import('../../src/labs/bloom/solution.ts')
    const lab = labs['bloom-filter']
    const answersTo = (code: string, load: typeof loadLab) =>
      runLab(lab, code, { load, lineOf: () => null }).answers
    expect(answersTo(bloom, python.loadLab)).toEqual(answersTo(solution, loadLab))
  })
})
