// The three stars: every worked answer earns them, each star is missed for the
// reason it is there for, and the usual ways round them don't work.
import { describe, expect, it } from 'vitest'
import type { Project, ProjectNode } from '../../src/engine/project.ts'
import { runProfile } from '../../src/engine/load/profile.ts'
import { runLoad } from '../../src/engine/load/run.ts'
import { VirtualClock } from '../../src/engine/logic/clock.ts'
import { runLogic } from '../../src/engine/logic/run.ts'
import type { Scenario } from '../../src/engine/logic/types.ts'
import {
  afterCheck,
  afterSolutionShown,
  judgedProject,
  judgeStars,
  noProgress,
  progressSchema,
  type Runners,
} from '../../src/engine/stars.ts'
import { lineOf, loadHandler } from '../../src/sandbox/compile.ts'
import { clicks } from '../../src/scenarios/clicks/index.ts'
import { referenceProject as clicksAnswer } from '../../src/scenarios/clicks/solution.ts'
import { livechat } from '../../src/scenarios/livechat/index.ts'
import { referenceProject as livechatAnswer } from '../../src/scenarios/livechat/solution.ts'
import { tickets } from '../../src/scenarios/tickets/index.ts'
import { referenceProject as ticketsAnswer } from '../../src/scenarios/tickets/solution.ts'
import { chatbot } from '../../src/scenarios/chatbot/index.ts'
import { referenceProject as chatbotAnswer } from '../../src/scenarios/chatbot/solution.ts'
import { shop } from '../../src/scenarios/ecommerce/index.ts'
import { orders } from '../../src/scenarios/orders/index.ts'
import { referenceProject as ordersAnswer } from '../../src/scenarios/orders/solution.ts'
import { referenceProject as shopAnswer } from '../../src/scenarios/ecommerce/solution.ts'
import { payments } from '../../src/scenarios/payments/index.ts'
import { referenceProject as paymentsAnswer } from '../../src/scenarios/payments/solution.ts'
import { shortener } from '../../src/scenarios/shortener/index.ts'
import { solutions } from '../../src/scenarios/solutions.ts'
import { referenceProject as shortenerAnswer } from '../../src/scenarios/shortener/solution.ts'
import { streaming } from '../../src/scenarios/streaming/index.ts'
import { referenceProject as streamingAnswer } from '../../src/scenarios/streaming/solution.ts'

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

const challenges: [string, Scenario, () => Project][] = [
  ['streaming', streaming, streamingAnswer],
  ['shortener', shortener, shortenerAnswer],
  ['shop', shop, shopAnswer],
  ['chatbot', chatbot, chatbotAnswer],
  ['orders', orders, ordersAnswer],
  ['tickets', tickets, ticketsAnswer],
  ['payments', payments, paymentsAnswer],
  ['clicks', clicks, clicksAnswer],
  ['livechat', livechat, livechatAnswer],
]

/** A design with other settings on one component. */
function withSettings(project: Project, id: string, aws: Record<string, unknown>): Project {
  const set = (node: ProjectNode) =>
    node.id === id
      ? { ...node, params: { ...node.params, aws: { ...node.params.aws, ...aws } } }
      : node
  return { ...project, nodes: project.nodes.map(set) }
}

const reasons = (result: Awaited<ReturnType<typeof judgeStars>>, star: number) =>
  result.checks[star - 1]!.reasons.join(' ')

const LONG = 60_000

describe('the worked answers', () => {
  it('there is one to show for every challenge with stars', () => {
    const withStars = challenges.map(([, scenario]) => scenario)

    expect(withStars.every((scenario) => scenario.budgetUsd! > 0)).toBe(true)
    expect(Object.keys(solutions).sort()).toEqual(withStars.map((scenario) => scenario.id).sort())
  })

  it.each(challenges)(
    '%s earns all three stars',
    async (_, scenario, answer) => {
      const result = await judgeStars(answer(), scenario, runners)

      expect(result.checks.map((check) => check.reasons)).toEqual([[], [], []])
      expect(result.stars).toBe(3)
    },
    LONG,
  )
})

describe('missing a star', () => {
  it('gives none, and doesn’t go on, while a test fails', async () => {
    const result = await judgeStars(chatbot.createProject(), chatbot, runners)

    expect(result.stars).toBe(0)
    expect(result.checks.map((check) => check.passed)).toEqual([false, null, null])
    expect(reasons(result, 1)).toBe(
      'Tests 2, 3 and 5 fail. Run them on the Tests tab to see why.',
    )
  })

  it('says which target the traffic breaks', async () => {
    const small = withSettings(shortenerAnswer(), 'app', { instances: 2 })

    const result = await judgeStars(small, shortener, runners)

    expect(result.stars).toBe(1)
    expect(result.checks.map((check) => check.passed)).toEqual([true, false, null])
    expect(reasons(result, 2)).toMatch(/Follow a link: .* of requests fail/)
  }, LONG)

  it('says when the servers left can’t carry the traffic', async () => {
    const enough = withSettings(shortenerAnswer(), 'app', { instances: 6 })

    const result = await judgeStars(enough, shortener, runners)

    expect(result.stars).toBe(2)
    expect(reasons(result, 3)).toContain('Without zone a')
    expect(reasons(result, 3)).toContain('The servers left in app can’t carry the traffic.')
  }, LONG)

  it('says when nothing is left in the other zones', async () => {
    const oneZone = withSettings(chatbotAnswer(), 'app', { zones: '1' })

    const result = await judgeStars(oneZone, chatbot, runners)

    expect(result.stars).toBe(2)
    expect(reasons(result, 3)).toContain('app has nothing left running.')
  }, LONG)

  it('says when there is no load balancer to stop using dead servers', async () => {
    const answer = chatbotAnswer()
    const direct: Project = {
      ...answer,
      nodes: answer.nodes
        .filter((node) => node.id !== 'lb')
        .map((node) =>
          node.id === 'gateway'
            ? { ...node, code: node.code!.replace("'lb'", "'app'") }
            : node,
        ),
      edges: [
        ...answer.edges.filter((edge) => edge.from !== 'lb' && edge.to !== 'lb'),
        { from: 'gateway', to: 'app' },
      ],
    }

    const result = await judgeStars(direct, chatbot, runners)

    expect(result.stars).toBe(2)
    expect(reasons(result, 3)).toContain('app has no load balancer')
  }, LONG)

  it('says when it costs more than the budget', async () => {
    const dear = withSettings(chatbotAnswer(), 'ai', { model: 'haiku-4.5' })

    const result = await judgeStars(dear, chatbot, runners)

    expect(result.stars).toBe(2)
    expect(reasons(result, 3)).toMatch(/costs \$[\d,]+ a month, and the budget is \$2,300/)
  }, LONG)
})

describe('work done after the answer', () => {
  it('misses the second star when messages wait too long', async () => {
    const few = withSettings(ordersAnswer(), 'queue', { concurrency: 10 })

    const result = await judgeStars(few, orders, runners)

    expect(result.stars).toBe(1)
    expect(reasons(result, 2)).toMatch(
      /^Messages in queue wait up to \d+ s, and should be handled within 5 s\.$/,
    )
  }, LONG)

  it('misses the third when the lost zone held the only server for a queue', async () => {
    const oneZone = withSettings(ordersAnswer(), 'app3', { zones: '1' })

    const result = await judgeStars(oneZone, orders, runners)

    expect(result.stars).toBe(2)
    expect(reasons(result, 3)).toContain('Messages in queue2 wait up to')
    expect(reasons(result, 3)).toContain('app3 has nothing left running.')
  }, LONG)
})

describe('judging fairly', () => {
  it('uses the challenge’s traffic and no failures, whatever the design says', () => {
    const answer = shortenerAnswer()
    const eased: Project = {
      ...answer,
      seed: 99,
      traffic: { ...answer.traffic, rps: 1, averageRps: 1 },
      failures: [{ kind: 'lose-zone', target: 'a', atS: 1, forS: 10 }],
    }

    expect(judgedProject(eased, shortener)).toEqual(judgedProject(answer, shortener))
  })

  it('puts back the settings that are not design choices, and keeps the rest', () => {
    let cheat = withSettings(chatbotAnswer(), 'ai', { tokensOut: 0, latencyMs: 1, model: 'haiku-4.5' })
    cheat = withSettings(cheat, 'app', { perInstance: 9999, instances: 4 })
    cheat = withSettings(cheat, 'db', { storedGb: 0, itemKb: 0.1, rcu: 10 })

    const judged = judgedProject(cheat, chatbot)
    const settings = (id: string) => judged.nodes.find((node) => node.id === id)!.params.aws

    expect(settings('ai')).toEqual({ model: 'haiku-4.5' })
    expect(settings('app')).toEqual({ zones: '2', instances: 4 })
    expect(settings('db')).toEqual({ rcu: 10 })
  })
})

describe('what is kept', () => {
  it('remembers a try, and the best stars', () => {
    const first = afterCheck(noProgress, 0)
    expect(first).toEqual({ ...noProgress, tried: true })

    const two = afterCheck(first, 2)
    expect(afterCheck(two, 1).best).toBe(2)
  })

  it('marks stars first earned after seeing the solution', () => {
    const one = afterCheck(noProgress, 1)
    const seen = afterSolutionShown(one)

    expect(seen).toEqual({ ...one, seenSolution: true })
    expect(afterCheck(seen, 1).afterSolution).toBe(false)
    expect(afterCheck(seen, 3)).toMatchObject({ best: 3, afterSolution: true })
  })

  it('refuses a saved record that makes no sense', () => {
    expect(progressSchema.safeParse(noProgress).success).toBe(true)
    expect(progressSchema.safeParse({ ...noProgress, best: 4 }).success).toBe(false)
    expect(progressSchema.safeParse({ best: 1 }).success).toBe(false)
  })
})
