// The consistent hashing lab: what the learner's shardFor is asked, and how the
// answers are judged. The code itself is loaded by whoever calls this.
import { hash } from '../hash.ts'
import type { CodeError } from '../logic/types.ts'

export { hash }

export type ShardFor = (key: string, servers: string[]) => unknown

export const SERVER_NAMES = ['A', 'B', 'C', 'D', 'E', 'F']
export const MIN_SERVERS = 2
export const START_SERVERS = 4
/** The busiest server may hold this many times an even share. A ring with 10 or
    more points for each server stays inside it, and one with 3 or fewer doesn't. */
const MAX_IMBALANCE = 1.4
/** Adding a server may move this many times an even share. */
const MAX_MOVED = 1.5

export const keys = Array.from({ length: 1000 }, (_, i) => `user:${i + 1}`)

export interface ShardRun {
  keys: string[]
  servers: string[]
}

const serversOf = (size: number) => SERVER_NAMES.slice(0, size)
const sizes = SERVER_NAMES.map((_, i) => i + 1).filter((size) => size >= MIN_SERVERS)
const WITHOUT_B = ['A', 'C', 'D']

/** Every question put to the code, in the order toAnswers expects. */
export const shardRuns = (): ShardRun[] => [
  ...sizes.map((size) => ({ keys, servers: serversOf(size) })),
  // The starting servers again, asked backwards: the answers must not change.
  { keys: [...keys].reverse(), servers: serversOf(START_SERVERS) },
  { keys, servers: WITHOUT_B },
]

export interface ShardJob {
  kind: 'shards'
  seed: number
  code: string
  runs: ShardRun[]
}

export interface ShardResult {
  /** The server given for each key of each run. Empty when the code failed. */
  owners: string[][]
  error: CodeError | null
}

interface ShardHost {
  load: (code: string) => ShardFor
  lineOf: (error: unknown) => number | null
  /** A run is starting, so a slow one can be told from a stuck one. */
  onRun?: (index: number) => void
}

export function runShards(job: ShardJob, host: ShardHost): ShardResult {
  try {
    const shardFor = host.load(job.code)
    const owners = job.runs.map((run, index) => {
      host.onRun?.(index)
      // A fresh list each time, so that changing it changes nothing.
      return run.keys.map((key) => String(shardFor(key, [...run.servers])).slice(0, 40))
    })
    return { owners, error: null }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return {
      owners: [],
      error: { component: 'shardFor', line: host.lineOf(error), message },
    }
  }
}

/** The answers by what was asked, each list in the order of `keys`. */
export interface ShardAnswers {
  /** By number of servers. */
  bySize: Record<number, string[]>
  askedBackwards: string[]
  withoutB: string[]
}

export function toAnswers(owners: string[][]): ShardAnswers {
  return {
    bySize: Object.fromEntries(sizes.map((size, i) => [size, owners[i]!])),
    askedBackwards: [...owners[sizes.length]!].reverse(),
    withoutB: owners[sizes.length + 1]!,
  }
}

export const countsOf = (owners: string[], servers: string[]) =>
  servers.map((server) => owners.filter((owner) => owner === server).length)

export const movedBetween = (before: string[], after: string[]) =>
  before.filter((owner, i) => owner !== after[i]).length

export interface LabTest {
  name: string
  passed: boolean
  detail: string
}

const count = (value: number) => value.toLocaleString('en-US')

/** A key given to something that isn't one of the servers. */
function strayed({ bySize, withoutB }: ShardAnswers): string | null {
  const asked = [
    ...sizes.map((size) => ({ servers: serversOf(size), owners: bySize[size]! })),
    { servers: WITHOUT_B, owners: withoutB },
  ]
  for (const { servers, owners } of asked) {
    const i = owners.findIndex((owner) => !servers.includes(owner))
    if (i >= 0) {
      return `With servers ${servers.join(', ')}, ${keys[i]} went to "${owners[i]}".`
    }
  }
  return null
}

function sameAgain({ bySize, askedBackwards }: ShardAnswers): Omit<LabTest, 'name'> {
  const first = bySize[START_SERVERS]!
  const i = first.findIndex((owner, index) => owner !== askedBackwards[index])
  if (i < 0) return { passed: true, detail: 'Asked twice, in a different order.' }
  return {
    passed: false,
    detail: `${keys[i]} went to ${first[i]}, then to ${askedBackwards[i]} when asked again.`,
  }
}

function spread({ bySize }: ShardAnswers): Omit<LabTest, 'name'> {
  const worst = sizes
    .map((size) => {
      const most = Math.max(...countsOf(bySize[size]!, serversOf(size)))
      return { size, most, share: keys.length / size }
    })
    .sort((a, b) => b.most / b.share - a.most / a.share)[0]!
  const passed = worst.most <= worst.share * MAX_IMBALANCE
  return {
    passed,
    detail:
      `With ${worst.size} servers the busiest holds ${count(worst.most)} keys. ` +
      `An even share is ${count(Math.round(worst.share))}. ` +
      `Up to ${count(Math.floor(worst.share * MAX_IMBALANCE))} is allowed.`,
  }
}

function adding({ bySize }: ShardAnswers): Omit<LabTest, 'name'> {
  const before = bySize[START_SERVERS]!
  const after = bySize[START_SERVERS + 1]!
  const added = SERVER_NAMES[START_SERVERS]
  const moved = movedBetween(before, after)
  const elsewhere = before.filter((owner, i) => owner !== after[i] && after[i] !== added).length
  const enough = keys.length / (START_SERVERS + 1)
  const of = `${count(moved)} of ${count(keys.length)} keys moved`

  if (moved === 0) return { passed: false, detail: `The new server, ${added}, got no keys.` }
  if (elsewhere > 0) {
    return {
      passed: false,
      detail: `${of}, ${count(elsewhere)} of them between servers that were already there.`,
    }
  }
  if (moved > enough * MAX_MOVED) {
    return { passed: false, detail: `${of}. About ${count(enough)} is enough.` }
  }
  return { passed: true, detail: `${of}, all to the new server.` }
}

function removing({ bySize, withoutB }: ShardAnswers): Omit<LabTest, 'name'> {
  const before = bySize[START_SERVERS]!
  const needless = before.filter((owner, i) => owner !== 'B' && owner !== withoutB[i]).length
  if (needless > 0) {
    return {
      passed: false,
      detail: `${count(needless)} keys moved although their server was still there.`,
    }
  }
  const own = before.filter((owner) => owner === 'B').length
  return { passed: true, detail: `Only B's ${count(own)} keys moved.` }
}

export function judge(answers: ShardAnswers): LabTest[] {
  const stray = strayed(answers)
  const rest = [
    { name: 'A key always goes to the same server', check: sameAgain },
    { name: 'Keys are spread evenly', check: spread },
    { name: 'Adding a server moves only a few keys', check: adding },
    { name: 'Removing a server moves only its keys', check: removing },
  ]
  return [
    {
      name: 'Every key goes to one of the servers',
      passed: !stray,
      detail: stray ?? `Checked with ${MIN_SERVERS} to ${SERVER_NAMES.length} servers.`,
    },
    // Counting and comparing mean nothing while keys go nowhere.
    ...rest.map(({ name, check }) => ({
      name,
      ...(stray ? { passed: false, detail: 'Fix the first test first.' } : check(answers)),
    })),
  ]
}
