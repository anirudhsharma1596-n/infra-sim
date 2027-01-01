// A Cache box that runs the learner's eviction code.
import { describe, expect, it } from 'vitest'
import { hasOwnPolicy } from '../../src/catalog/settings.ts'
import { buildLoadInput, buildProfileJob } from '../../src/engine/load/job.ts'
import { tryPolicies } from '../../src/engine/load/policy.ts'
import { runProfile } from '../../src/engine/load/profile.ts'
import { runLoad } from '../../src/engine/load/run.ts'
import type { ProfileJob, RequestProfile } from '../../src/engine/load/types.ts'
import { VirtualClock } from '../../src/engine/logic/clock.ts'
import type { Project } from '../../src/engine/project.ts'
import { solution as lru } from '../../src/labs/cache/solution.ts'
import { starter as nothing } from '../../src/labs/cache/starter.ts'
import { lineOf, loadHandler, loadLab } from '../../src/sandbox/compile.ts'
import { streaming } from '../../src/scenarios/streaming/index.ts'
import { referenceProject } from '../../src/scenarios/streaming/solution.ts'

const host = () => ({
  clock: new VirtualClock(),
  nextTurn: () => new Promise<void>((resolve) => setImmediate(resolve)),
  load: loadHandler,
  lineOf,
})
const policyHost = { load: loadLab, lineOf: (error: unknown) => lineOf(error, 'lab') }

const group = (id: string, items: 'videos' | 'users' | null) => ({
  id,
  holder: 'cache',
  inMemory: false,
  key: id,
  items,
  ttlSeconds: null,
  filled: true,
})

const profile: RequestProfile = {
  name: 'watch',
  error: null,
  groups: [group('videos', 'videos')],
  variants: [
    {
      decisions: [{ kind: 'lookup', group: 'videos', hit: false }],
      root: { component: 'users', side: 'read', rejected: false, stages: [] },
      ok: true,
    },
  ],
}

/** One cache with room for `capacity` of `videos` videos. */
const job = (code: string, capacity = 500, videos = 5000): ProfileJob => ({
  kind: 'profile',
  seed: 1,
  design: { nodes: [], edges: [] },
  requests: [],
  data: streaming.data,
  policies: {
    caches: [{ id: 'cache', code, capacity }],
    audience: { videos, users: 1, skew: 0.8 },
    mix: { watch: 1 },
  },
})

const tried = (code: string, capacity?: number, videos?: number) =>
  tryPolicies(job(code, capacity, videos), [profile], policyHost)

const store = (body: string) => `function createCache(capacity) {
  const items = new Map()
  return { get: (key) => items.get(key), set: (key, value) => { ${body} } }
}`
const fifo = store(
  'if (items.size >= capacity && !items.has(key)) items.delete(items.keys().next().value); items.set(key, value)',
)

describe('trying an eviction policy', () => {
  it('finds your least recently used cache does exactly as well as the built-in one', () => {
    expect(tried(lru)).toEqual({ efficiency: { videos: 1 }, errors: [] })
  })

  it('finds a cache that keeps nothing never hits', () => {
    expect(tried(nothing).efficiency.videos).toBe(0)
  })

  it('ranks first in, first out below least recently used', () => {
    const { efficiency, errors } = tried(fifo)

    expect(errors).toEqual([])
    expect(efficiency.videos).toBeGreaterThan(0.5)
    expect(efficiency.videos).toBeLessThan(0.99)
  })

  it('gives the same answer every time', () => {
    expect(tried(fifo)).toEqual(tried(fifo))
  })

  it('matters little when everything fits', () => {
    expect(tried(fifo, 100_000, 100).efficiency.videos).toBeCloseTo(1, 2)
  })

  it('refuses a cache that holds more than its room', () => {
    const { efficiency, errors } = tried(store('items.set(key, value)'))

    expect(errors[0]!.message).toMatch(/holds [\d,]+ items, more than its room/)
    expect(errors[0]!.component).toBe('cache')
    expect(efficiency.videos).toBe(0)
  })

  it('refuses a cache that gives back the wrong value', () => {
    const wrong = `function createCache() { return { get: () => 'stale', set() {} } }`

    expect(tried(wrong).errors[0]!.message).toContain('wrong value')
  })

  it('names the line of a mistake', () => {
    const broken = `function createCache() {
  return { get: () => missing, set() {} }
}`

    expect(tried(broken).errors[0]).toMatchObject({ component: 'cache', line: 2 })
  })

  it('has nothing to say about a cache nothing is looked up in', () => {
    expect(tryPolicies(job(lru), [], policyHost)).toEqual({ efficiency: {}, errors: [] })
  })
})

/** The reference solution with the Cache running this code. */
function withPolicy(code: string): Project {
  const project = referenceProject()
  const cache = project.nodes.find((node) => node.type === 'cache')!
  cache.params.aws = { ...cache.params.aws, eviction: 'own' }
  cache.code = code
  return project
}

async function load(project: Project) {
  const job = buildProfileJob(project, streaming)
  const profiles = await runProfile(job, host())
  const policies = tryPolicies(job, profiles, policyHost)
  return runLoad(buildLoadInput(project, streaming, profiles, policies))
}

describe('the Cache box running your code', () => {
  it('only does when set to', () => {
    const project = referenceProject()
    const cache = project.nodes.find((node) => node.type === 'cache')!

    expect(hasOwnPolicy(cache)).toBe(false)
    expect(buildProfileJob(project, streaming).policies).toBeUndefined()
    const own = withPolicy(lru).nodes.find((node) => node.type === 'cache')!
    expect(hasOwnPolicy(own)).toBe(true)
    expect(buildProfileJob(withPolicy(lru), streaming).policies!.caches).toHaveLength(1)
  })

  it('loads the database alike with the built-in cache and your own LRU', async () => {
    const builtIn = await load(referenceProject())
    const own = await load(withPolicy(lru))

    expect(own.errors).toEqual([])
    expect(own.summary.nodes.db!.peakArrivals).toBeCloseTo(builtIn.summary.nodes.db!.peakArrivals, 6)
  })

  it('loads the database far more with a cache that keeps nothing', async () => {
    const own = await load(withPolicy(lru))
    const none = await load(withPolicy(nothing))

    expect(none.errors).toEqual([])
    expect(none.summary.nodes.db!.peakArrivals).toBeGreaterThan(
      own.summary.nodes.db!.peakArrivals * 2,
    )
  })

  it('shows a mistake in the code with the results', async () => {
    const result = await load(withPolicy('const nothing = 1'))

    expect(result.errors.map((error) => error.message)).toEqual([
      'Define a function called createCache.',
    ])
  })
})
