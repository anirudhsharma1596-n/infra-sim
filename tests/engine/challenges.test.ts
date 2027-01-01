// The URL shortener and the online shop: each has a worked answer that passes
// its tests and holds up under its traffic, and a starter that doesn't.
import { describe, expect, it } from 'vitest'
import { buildLoadInput, buildProfileJob } from '../../src/engine/load/job.ts'
import { runProfile } from '../../src/engine/load/profile.ts'
import { runLoad } from '../../src/engine/load/run.ts'
import { VirtualClock } from '../../src/engine/logic/clock.ts'
import { buildJob } from '../../src/engine/logic/job.ts'
import { judge } from '../../src/engine/logic/judge.ts'
import { runLogic } from '../../src/engine/logic/run.ts'
import type { Scenario } from '../../src/engine/logic/types.ts'
import type { Project } from '../../src/engine/project.ts'
import { lineOf, loadHandler } from '../../src/sandbox/compile.ts'
import { shop } from '../../src/scenarios/ecommerce/index.ts'
import { referenceProject as shopAnswer } from '../../src/scenarios/ecommerce/solution.ts'
import { shortener } from '../../src/scenarios/shortener/index.ts'
import { referenceProject as shortenerAnswer } from '../../src/scenarios/shortener/solution.ts'

const host = () => ({
  clock: new VirtualClock(),
  nextTurn: () => new Promise<void>((resolve) => setImmediate(resolve)),
  load: loadHandler,
  lineOf,
})

async function failures(project: Project, scenario: Scenario) {
  const runs = await runLogic(buildJob(project, scenario), host())
  return scenario.tests.flatMap((test, i) => {
    const { passed, reason } = judge(test, runs[i]!)
    return passed ? [] : [`${test.id}: ${reason}`]
  })
}

const failed = async (project: Project, scenario: Scenario) =>
  (await failures(project, scenario)).map((line) => line.split(':')[0])

async function load(project: Project, scenario: Scenario) {
  const profiles = await runProfile(buildProfileJob(project, scenario), host())
  return runLoad(buildLoadInput(project, scenario, profiles))
}

const misses = (result: Awaited<ReturnType<typeof load>>) =>
  Object.values(result.summary.types)
    .filter((type) => !type.meets)
    .map((type) => `${type.label}: p99 ${type.p99Ms} ms, errors ${type.errorRate}`)

/** The answer with the code taken off some boxes, so they get the starting code. */
function starting(project: Project, ids: string[]): Project {
  const nodes = project.nodes.map((node) => {
    if (!ids.includes(node.id)) return node
    const copy = { ...node }
    delete copy.code
    return copy
  })
  return { ...project, nodes }
}

const changed = (project: Project, id: string, from: string, to: string): Project => ({
  ...project,
  nodes: project.nodes.map((node) => {
    if (node.id !== id) return node
    expect(node.code).toContain(from)
    return { ...node, code: node.code!.replace(from, to) }
  }),
})

describe('the URL shortener', () => {
  it('passes all its tests with the worked answer', async () => {
    expect(await failures(shortenerAnswer(), shortener)).toEqual([])
  })

  it('fails some with the starting code', async () => {
    const project = starting(shortenerAnswer(), ['app'])

    expect(await failed(project, shortener)).toEqual(['shorten', 'no-url', 'follow-again'])
  })

  it('meets its targets under load with the worked answer', async () => {
    const result = await load(shortenerAnswer(), shortener)

    expect(result.errors).toEqual([])
    expect(misses(result)).toEqual([])
    expect(result.cost!.totalUsd).toBeGreaterThan(0)
  })
})

describe('the online shop', () => {
  it('passes all its tests with the worked answer', async () => {
    expect(await failures(shopAnswer(), shop)).toEqual([])
  })

  it('fails most with the starting code', async () => {
    const project = starting(shopAnswer(), ['app', 'app2'])

    expect(await failed(project, shop)).toEqual([
      'browse-again',
      'product',
      'cart',
      'order',
      'paid',
      'payment-down',
    ])
  })

  it('refuses a design that charges the card while the user waits', async () => {
    const paying = changed(
      shopAnswer(),
      'app',
      "const queued = await send('queue', { user: req.token, item: req.item })",
      "const queued = await send('pay', { op: 'charge' })",
    )
    const project = changed(
      paying,
      'app',
      'return queued.status === 202 ?',
      'return queued.status === 200 ?',
    )
    project.edges.push({ from: 'app', to: 'pay' })

    expect((await failures(project, shop)).join()).toContain('while the user waited')
  })

  it('finds an order that is lost when payment fails', async () => {
    const project = changed(
      shopAnswer(),
      'app2',
      'if (paid.status !== 200) return paid',
      'if (paid.status !== 200) return { status: 200 }',
    )

    expect(await failed(project, shop)).toEqual(['payment-down'])
  })

  it('meets its targets under load, and keeps up with the orders', async () => {
    const result = await load(shopAnswer(), shop)

    expect(result.errors).toEqual([])
    expect(misses(result)).toEqual([])
    expect(result.queues[0]!.oldestS).toBeLessThan(5)
    expect(result.queues[0]!.left).toBeLessThan(100)
  })

  it('keeps users quick, but falls behind, when too few orders are handled at once', async () => {
    const project = shopAnswer()
    project.nodes.find((node) => node.id === 'queue')!.params.aws = { concurrency: 20 }

    const result = await load(project, shop)

    expect(misses(result)).toEqual([])
    expect(result.queues[0]!.left).toBeGreaterThan(1000)
    expect(result.bottleneck.component).toBe('queue')
  })
})
