// Tries the learner's eviction code on a sample of the keys a cache would see,
// next to least recently used on the same sample. The load run then scales its
// calculated hit ratio by how the two compare. Runs in the sandbox.
import { policies } from '../labs/cache.ts'
import type { LabHost } from '../labs/types.ts'
import { SimError } from '../logic/errors.ts'
import type { CodeError } from '../logic/types.ts'
import { createRng } from '../rng.ts'
import type { PolicyResult, ProfileJob, RequestProfile } from './types.ts'

/** Larger key spaces are scaled down to this, and the cache with them. */
const SAMPLE_KEYS = 2_000
const LOOKUPS = 40_000
/** Left out of the count, while the cache fills. */
const WARM_UP = 10_000

interface Trial {
  /** Key groups: how many keys, and how often it is looked up. */
  groups: { id: string; keys: number; weight: number }[]
  capacity: number
}

/** The groups one cache holds, scaled down to a size worth trying. */
function trialOf(
  cache: { id: string; capacity: number },
  profiles: RequestProfile[],
  { audience, mix }: NonNullable<ProfileJob['policies']>,
): Trial {
  const groups = new Map<string, { id: string; keys: number; weight: number }>()
  for (const profile of profiles) {
    const looked = new Set(
      profile.variants.flatMap(({ decisions }) =>
        decisions.flatMap((decision) => (decision.kind === 'lookup' ? [decision.group] : [])),
      ),
    )
    for (const group of profile.groups) {
      if (group.holder !== cache.id || group.inMemory || !group.filled) continue
      if (!looked.has(group.id)) continue
      const keys = (group.items && audience[group.items]) || 1
      const known = groups.get(group.id) ?? { id: group.id, keys, weight: 0 }
      known.weight += mix[profile.name] ?? 0
      groups.set(group.id, known)
    }
  }

  const found = [...groups.values()]
  const total = found.reduce((sum, group) => sum + group.keys, 0)
  const scale = Math.min(1, SAMPLE_KEYS / Math.max(1, total))
  const unmixed = found.every((group) => group.weight === 0)
  return {
    groups: found.map(({ id, keys, weight }) => ({
      id,
      keys: Math.max(1, Math.round(keys * scale)),
      weight: unmixed ? 1 : weight,
    })),
    capacity: cache.capacity > 0 ? Math.max(1, Math.round(cache.capacity * scale)) : 0,
  }
}

interface Lookup {
  group: number
  key: string
}

/** The same run of lookups for every policy. */
function lookups({ groups }: Trial, skew: number, seed: number): Lookup[] {
  const rng = createRng(seed)
  const running = (sizes: number[]) => {
    let total = 0
    return sizes.map((size) => (total += size))
  }
  const pick = (totals: number[]) => {
    const at = rng() * totals.at(-1)!
    let low = 0
    let high = totals.length - 1
    while (low < high) {
      const middle = (low + high) >> 1
      if (totals[middle]! < at) low = middle + 1
      else high = middle
    }
    return low
  }

  const groupTotals = running(groups.map((group) => group.weight))
  const keyTotals = groups.map(({ keys }) =>
    running(Array.from({ length: keys }, (_, i) => (i + 1) ** -skew)),
  )
  return Array.from({ length: LOOKUPS }, () => {
    const group = pick(groupTotals)
    return { group, key: `${groups[group]!.id}#${pick(keyTotals[group]!)}` }
  })
}

interface Cache {
  get: (key: string) => unknown
  set: (key: string, value: unknown) => unknown
}

const count = (value: number) => value.toLocaleString('en-US')

/** Hits in each group, after the warm-up. */
function replay(cache: Cache, stream: Lookup[], trial: Trial): number[] {
  const hits = trial.groups.map(() => 0)
  stream.forEach(({ group, key }, i) => {
    const value = `value of ${key}`
    const found = cache.get(key)
    if (found === undefined || found === null) cache.set(key, value)
    else if (found !== value) throw new SimError('Your cache gave back the wrong value for a key.')
    else if (i >= WARM_UP) hits[group]!++
  })

  const held = [...new Set(stream.map(({ key }) => key))].filter((key) => {
    const found = cache.get(key)
    return found !== undefined && found !== null
  }).length
  if (held > trial.capacity) {
    throw new SimError(
      `Your cache holds ${count(held)} items, more than its room for ${count(trial.capacity)}.`,
    )
  }
  return hits
}

export function tryPolicies(
  job: ProfileJob,
  profiles: RequestProfile[],
  host: LabHost,
): PolicyResult {
  const efficiency: Record<string, number> = {}
  const errors: CodeError[] = []

  job.policies?.caches.forEach((cache, index) => {
    host.onStep?.(index)
    const trial = trialOf(cache, profiles, job.policies!)
    if (trial.groups.length === 0) return
    const stream = lookups(trial, job.policies!.audience.skew, job.seed)

    try {
      const create = host.load(cache.code, 'createCache', {})
      const theirs = create(trial.capacity) as Partial<Cache> | null
      if (typeof theirs?.get !== 'function' || typeof theirs.set !== 'function') {
        throw new SimError('createCache must return an object with get and set.')
      }
      const yours = replay(theirs as Cache, stream, trial)
      const usual = replay(policies.lru(trial.capacity), stream, trial)
      trial.groups.forEach(({ id }, i) => {
        efficiency[id] = usual[i]! > 0 ? yours[i]! / usual[i]! : 1
      })
    } catch (error) {
      errors.push({
        component: cache.id,
        line: host.lineOf(error),
        message: error instanceof Error ? error.message : String(error),
      })
      // Until it is put right, it caches nothing.
      for (const { id } of trial.groups) efficiency[id] = 0
    }
  })

  return { efficiency, errors }
}
