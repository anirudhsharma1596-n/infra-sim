// The whole path from a design to load results: find the paths the code can
// take, then push traffic along them.
import { describe, expect, it } from 'vitest'
import { buildLoadInput, buildProfileJob } from '../../src/engine/load/job.ts'
import { runProfile } from '../../src/engine/load/profile.ts'
import { runLoad } from '../../src/engine/load/run.ts'
import type { RequestProfile, Visit } from '../../src/engine/load/types.ts'
import { VirtualClock } from '../../src/engine/logic/clock.ts'
import type { Project } from '../../src/engine/project.ts'
import { lineOf, loadHandler } from '../../src/sandbox/compile.ts'
import { streaming } from '../../src/scenarios/streaming/index.ts'
import { referenceProject, solutionCode } from '../../src/scenarios/streaming/solution.ts'

const profile = (project: Project) =>
  runProfile(buildProfileJob(project, streaming), {
    clock: new VirtualClock(),
    nextTurn: () => new Promise<void>((resolve) => setImmediate(resolve)),
    load: loadHandler,
    lineOf,
  })

const load = async (project: Project, rps = 5000) => {
  const input = buildLoadInput(project, streaming, await profile(project))
  return runLoad({ ...input, traffic: { ...input.traffic, rps, durationS: 20 } })
}

const withCode = (id: string, code: string): Project => {
  const project = referenceProject()
  project.nodes.find((node) => node.id === id)!.code = code
  return project
}

const visited = (visit: Visit): string[] => [
  visit.rejected ? `!${visit.component}` : visit.component,
  ...visit.stages.flat().flatMap(visited),
]
const paths = (profiles: RequestProfile[], name: string) =>
  profiles
    .find((item) => item.name === name)!
    .variants.map((variant) => ({
      path: visited(variant.root).join(' '),
      ok: variant.ok,
    }))

describe('finding the paths', () => {
  it('finds both the cache hit and the miss', async () => {
    const found = paths(await profile(referenceProject()), 'catalog')

    expect(found).toContainEqual({ path: 'users gateway lb app cache', ok: true })
    expect(found).toContainEqual({ path: 'users gateway lb app cache db cache', ok: true })
  })

  it('sees what the code does when the AI model turns it away', async () => {
    const found = paths(await profile(referenceProject()), 'recommend')

    expect(found).toContainEqual({ path: 'users gateway lb app db !ai db', ok: true })
    expect(found).toContainEqual({ path: 'users gateway lb !app', ok: false })
  })

  it('tells shared keys from keys per video or per user', async () => {
    const profiles = await profile(referenceProject())
    const groups = (name: string) => profiles.find((item) => item.name === name)!.groups

    expect(groups('catalog')).toMatchObject([
      { holder: 'cache', inMemory: false, key: 'catalog', items: null, ttlSeconds: 60 },
    ])
    expect(groups('video')).toMatchObject([
      { holder: 'cdn', inMemory: true, items: 'videos', ttlSeconds: null },
    ])
    expect(groups('recommend')).toEqual([])
  })

  it('reports a mistake in the code with its line', async () => {
    const profiles = await profile(
      withCode('gateway', "async function handle() {\n  throw new Error('broken')\n}"),
    )
    expect(profiles.find((item) => item.name === 'catalog')!.error).toEqual({
      component: 'gateway',
      line: 2,
      message: 'Error: broken',
    })
  })

  it('stops branching when code retries without end', async () => {
    const retry = `async function handle(req, send) {
  let reply
  do reply = await send('lb', req)
  while (reply.status !== 200)
  return reply
}`
    const found = paths(await profile(withCode('gateway', retry)), 'catalog')
    expect(found.length).toBeLessThanOrEqual(128)
  })
})

describe('load on the streaming designs', () => {
  it('meets the targets with the reference solution at 5,000 a second', async () => {
    const { summary } = await load(referenceProject())

    expect(summary.types.video!.meets).toBe(true)
    expect(summary.types.catalog!.meets).toBe(true)
    expect(summary.types.recommend!.meets).toBe(true)
    expect(summary.errorRate).toBeLessThan(0.001)
  })

  it('throttles the database when the catalog is not cached', async () => {
    const uncached = solutionCode['app-server']!.replace(
      'if (cached.status === 200) return cached',
      '',
    )
    const { summary, bottleneck } = await load(withCode('app', uncached))

    expect(bottleneck.component).toBe('db')
    // 1,500 catalog and 500 history reads, plus the fallback: with no history the
    // AI model gives no list, so the code reads 'popular' as well.
    expect(bottleneck.text).toContain(
      'Database is overloaded: 2,281 reads/s asked, 1,000 possible.',
    )
    expect(summary.types.catalog!.errorRate).toBeGreaterThan(0.4)
  })

  it('loads the database less once the code caches', async () => {
    const before = await load(withCode('app', streaming.starterCode['app-server']!), 1000)
    const after = await load(referenceProject(), 1000)

    // 300 catalog reads a second go away; 100 history reads arrive with recommend.
    expect(before.summary.nodes.db!.peakArrivals).toBeCloseTo(300, 0)
    expect(after.summary.nodes.db!.peakArrivals).toBeCloseTo(100, 0)
  })

  it('reports how often each lookup hits', async () => {
    const { hitRatios } = await load(referenceProject())

    expect(hitRatios).toMatchObject([
      { holder: 'cdn', inMemory: true, key: '/video/7', items: 'videos' },
      { holder: 'cache', inMemory: false, key: 'catalog', items: null },
    ])
    expect(hitRatios[0]!.ratio).toBeGreaterThan(0.4)
    expect(hitRatios[0]!.ratio).toBeLessThan(0.8)
    expect(hitRatios[1]!.ratio).toBeGreaterThan(0.99)
  })

  it('shows the starting code failing when the database turns it away', async () => {
    const { summary } = await load(withCode('app', streaming.starterCode['app-server']!))
    expect(summary.types.catalog!.errorRate).toBeCloseTo(1 / 3, 2)
  })

  it('gets no hits from a TTL of zero', async () => {
    const code = solutionCode['app-server']!.replace('ttlSeconds: 60', 'ttlSeconds: 0')
    const { hitRatios } = await load(withCode('app', code), 1000)
    expect(hitRatios.find((item) => item.holder === 'cache')!.ratio).toBe(0)
  })

  it('counts wrong answers as errors', async () => {
    const { summary } = await load(withCode('app', streaming.starterCode['app-server']!), 1000)
    // The starting code has no /recommend.
    expect(summary.types.recommend!.errorRate).toBe(1)
    expect(summary.types.recommend!.meets).toBe(false)
  })

  it('gives the same result for the same design and seed', async () => {
    expect(await load(referenceProject())).toEqual(await load(referenceProject()))
  })

  it('says when a request type has nowhere to go', async () => {
    const project = referenceProject()
    project.edges = project.edges.filter((edge) => edge.to !== 'cdn' && edge.to !== 'gateway')
    const { summary, errors } = await load(project)

    expect(summary.errorRate).toBe(1)
    expect(errors[0]!.message).toContain("Users isn't connected to")
  })
})
