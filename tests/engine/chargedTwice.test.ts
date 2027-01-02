// "Charged twice": the starting checkout takes the money twice, the worked
// answer doesn't, and the usual half answers are each caught by a test.
import { describe, expect, it } from 'vitest'
import { buildLoadInput, buildProfileJob } from '../../src/engine/load/job.ts'
import { runProfile } from '../../src/engine/load/profile.ts'
import { runLoad } from '../../src/engine/load/run.ts'
import { paymentTotals } from '../../src/engine/load/soFar.ts'
import { VirtualClock } from '../../src/engine/logic/clock.ts'
import { buildJob } from '../../src/engine/logic/job.ts'
import { judge } from '../../src/engine/logic/judge.ts'
import { runLogic } from '../../src/engine/logic/run.ts'
import type { Project } from '../../src/engine/project.ts'
import { judgedProject, judgeStars, type Runners } from '../../src/engine/stars.ts'
import { lineOf, loadHandler } from '../../src/sandbox/compile.ts'
import { payments } from '../../src/scenarios/payments/index.ts'
import { referenceProject } from '../../src/scenarios/payments/solution.ts'

const host = () => ({
  clock: new VirtualClock(),
  nextTurn: () => new Promise<void>((resolve) => setImmediate(resolve)),
  load: loadHandler,
  lineOf,
})

const runners: Runners = {
  tests: (job) => runLogic(job, host()),
  profile: async (job) => ({ profiles: await runProfile(job, host()) }),
  load: (input) => Promise.resolve(runLoad(input)),
}

/** The starting design with this code on the app server. */
function withCode(code: string): Project {
  const project = payments.createProject()
  return {
    ...project,
    nodes: project.nodes.map((node) => (node.id === 'app' ? { ...node, code } : node)),
  }
}

function withPayment(project: Project, aws: Record<string, unknown>): Project {
  return {
    ...project,
    nodes: project.nodes.map((node) =>
      node.id === 'pay' ? { ...node, params: { aws, azure: {} } } : node,
    ),
  }
}

/** The numbers of the tests that fail. */
async function failing(project: Project): Promise<number[]> {
  const runs = await runLogic(buildJob(project, payments), host())
  return payments.tests.flatMap((test, i) => (judge(test, runs[i]!).passed ? [] : [i + 1]))
}

async function reasonOf(project: Project, id: string): Promise<string | null> {
  const runs = await runLogic(buildJob(project, payments), host())
  const i = payments.tests.findIndex((test) => test.id === id)
  return judge(payments.tests[i]!, runs[i]!).reason
}

async function money(project: Project) {
  const profiles = await runProfile(buildProfileJob(project, payments), host())
  return paymentTotals(runLoad(buildLoadInput(project, payments, profiles)).ticks)!
}

/** A checkout that asks up to `tries` times, sending `extra` with the charge. */
const checkout = (extra: string, tries = 3, stop = 'paid.status === 200 || paid.status === 402') =>
  `async function handle(req, send, memory) {
  let paid
  for (let i = 0; i < ${tries}; i++) {
    paid = await send('pay', { op: 'charge', order: req.order, amount: req.amount${extra} })
    if (${stop}) break
  }
  if (paid.status !== 200) return paid
  await send('db', { op: 'put', key: 'order:' + req.order, value: { status: 'paid' } })
  return { status: 200, body: { status: 'paid' } }
}
`

describe('the starting checkout', () => {
  it('starts wired, with a provider that sometimes fails or loses the answer', () => {
    const project = payments.createProject()

    expect(project.nodes.map((node) => node.type)).toEqual([
      'users',
      'api-gateway',
      'app-server',
      'database',
      'payment',
    ])
    expect(project.nodes.at(-1)!.params.aws).toEqual({ errorPct: 1, lostPct: 2 })
  })

  it('asks again after a “no”, and takes money twice', async () => {
    const project = payments.createProject()

    expect(await failing(project)).toEqual([2, 4, 5])
    expect(await reasonOf(project, 'declined')).toMatch(/asked 3 times/)
    expect(await reasonOf(project, 'lost')).toBe('The customer was charged 2 times for one order.')
    expect(await reasonOf(project, 'twice')).toBe('The customer was charged 2 times for one order.')
  })

  it('charges some customers twice under load', async () => {
    const result = await money(payments.createProject())

    expect(result.charged).toBeCloseTo(12_000, -2)
    // The 2 in 100 whose answer is lost.
    expect(result.twice).toBeGreaterThan(200)
    expect(result.twice).toBeLessThan(280)
  })
})

describe('the worked answer', () => {
  it('passes every test', async () => {
    expect(await failing(referenceProject())).toEqual([])
  })

  it('charges nobody twice', async () => {
    expect((await money(referenceProject())).twice).toBe(0)
  })

  it('earns all three stars', async () => {
    const result = await judgeStars(referenceProject(), payments, runners)

    expect(result.checks.map((check) => check.reasons)).toEqual([[], [], []])
    expect(result.stars).toBe(3)
  }, 60_000)
})

describe('answers that are only half right', () => {
  it('trying again is needed', async () => {
    const once = withCode(checkout(', key: req.order', 1))

    expect(await failing(once)).toEqual([3, 4])
  })

  it('a key made from the user stops their next order', async () => {
    const byUser = withCode(checkout(', key: req.token'))

    expect(await failing(byUser)).toEqual([6])
    expect(await reasonOf(byUser, 'next')).toMatch(/Each order needs a key of its own/)
  })

  it('a new key for every try protects nothing', async () => {
    const fresh = withCode(checkout(", key: req.order + '-' + i"))

    expect(await failing(fresh)).toEqual([4])
  })

  it('looking in the database first doesn’t stop a second press', async () => {
    const looking = withCode(
      checkout('').replace(
        '  let paid\n',
        `  const done = await send('db', { op: 'get', key: 'order:' + req.order })
  if (done.status === 200) return { status: 200, body: { status: 'paid' } }
  let paid
`,
      ),
    )

    expect(await failing(looking)).toContain(5)
    expect(await failing(looking)).toContain(4)
  })

  it('giving up has to come early', async () => {
    const stubborn = withCode(checkout(', key: req.order', 12))

    expect(await failing(stubborn)).toEqual([7])
    expect(await reasonOf(stubborn, 'down')).toMatch(/asked 12 times/)
  })

  it('an order the company said no to isn’t saved', async () => {
    const saving = withCode(
      checkout(', key: req.order').replace('  if (paid.status !== 200) return paid\n', '').replace(
        "return { status: 200, body: { status: 'paid' } }",
        "return paid.status === 200 ? { status: 200, body: { status: 'paid' } } : paid",
      ),
    )

    expect(await failing(saving)).toEqual([2, 7])
  })
})

describe('the provider’s behaviour', () => {
  it('is scripted in the tests, whatever the box says', async () => {
    const worst = withPayment(referenceProject(), { lostPct: 100, declinePct: 100, errorPct: 100 })

    expect(await failing(worst)).toEqual([])
  })

  it('is as the problem set it when stars are judged', () => {
    const eased = withPayment(referenceProject(), { lostPct: 0, errorPct: 0, answerMs: 10 })

    const judged = judgedProject(eased, payments)

    expect(judged.nodes.find((node) => node.id === 'pay')!.params.aws).toEqual({
      errorPct: 1,
      lostPct: 2,
    })
  })

  it('costs the second star when anyone is charged twice', async () => {
    const answer = referenceProject()
    const keyless: Project = {
      ...answer,
      nodes: answer.nodes.map((node) =>
        node.id === 'app' ? { ...node, code: checkout('') } : node,
      ),
    }

    // Without the tests, which would stop it at the first star.
    const result = await judgeStars(keyless, { ...payments, tests: [] }, runners)

    expect(result.stars).toBe(1)
    expect(result.checks[1].reasons).toEqual([
      expect.stringMatching(/^\d+ customers are charged twice, and nobody may be\.$/),
    ])
  }, 60_000)
})
