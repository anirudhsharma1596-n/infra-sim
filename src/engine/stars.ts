// The three stars a challenge gives: ★ its tests pass, ★★ its load targets are
// met, ★★★ it comes through the loss of a zone and stays within its budget.
// Each needs the one before. The same design always gets the same stars.
import { z } from 'zod'
import type { ComponentType } from '../catalog/types.ts'
import { buildLoadInput, buildProfileJob } from './load/job.ts'
import { paymentTotals } from './load/soFar.ts'
import type { LoadInput, LoadResult, PolicyResult, ProfileJob, RequestProfile } from './load/types.ts'
import { buildJob } from './logic/job.ts'
import { errorText, judge } from './logic/judge.ts'
import type { LogicJob, RequestRun, Scenario } from './logic/types.ts'
import type { Project } from './project.ts'

/** When the zone is lost, and how long the design has to get back to its targets. */
export const LOSE_AT_S = 30
export const RECOVER_S = 120
/** Long enough to watch it for a while after that. */
const OUTAGE_RUN_S = LOSE_AT_S + RECOVER_S + 90
const ZONES = ['a', 'b', 'c']

/**
 * Settings that say what the world is like, not what the design does: how fast
 * and wordy the model is, how much data there is, the provider's limits.
 * Judging uses what the challenge starts with, or else the defaults, or a
 * learner could simply dial them down.
 */
export const fixedSettings: Partial<Record<ComponentType, string[]>> = {
  'app-server': ['perInstance'],
  websocket: ['connections', 'rateLimit'],
  payment: ['answerMs', 'declinePct', 'errorPct', 'lostPct', 'rateLimit'],
  'ai-model': [
    'requestsPerMinute',
    'toolCalls',
    'rejects',
    'failsFirst',
    'failPct',
    'latencyMs',
    'tokensIn',
    'tokensOut',
  ],
  'embedding-model': ['requestsPerMinute', 'latencyMs', 'tokens'],
  database: ['itemKb', 'storedGb'],
  postgres: ['storedGb'],
  mongodb: ['storedGb'],
  cassandra: ['storedGb'],
  'object-storage': ['storedGb'],
  'vector-db': ['vectors'],
  algorithm: ['items'],
  tool: ['workMs', 'failsFirst', 'failPct'],
  agent: ['failsFirst', 'failPct'],
}

/** The design as it is judged: the challenge's traffic, and nothing broken. */
export function judgedProject(project: Project, scenario: Scenario): Project {
  const set = scenario.createProject()
  const nodes = project.nodes.map((node) => {
    const aws = { ...node.params.aws }
    const given = set.nodes.find((other) => other.type === node.type)?.params.aws ?? {}
    for (const key of fixedSettings[node.type] ?? []) {
      if (key in given) aws[key] = given[key]
      else delete aws[key]
    }
    return { ...node, params: { ...node.params, aws } }
  })
  return { ...project, nodes, seed: set.seed, traffic: set.traffic, failures: [] }
}

export interface StarCheck {
  /** Null when not looked at, because the star before it was missed. */
  passed: boolean | null
  /** Why it was missed. */
  reasons: string[]
}

export interface StarResult {
  stars: 0 | 1 | 2 | 3
  checks: [StarCheck, StarCheck, StarCheck]
}

/** The steps that run code or heavy maths, which the app does elsewhere. */
export interface Runners {
  tests: (job: LogicJob) => Promise<RequestRun[]>
  profile: (job: ProfileJob) => Promise<{ profiles: RequestProfile[]; policies?: PolicyResult }>
  load: (input: LoadInput) => Promise<LoadResult>
}

const notLooked: StarCheck = { passed: null, reasons: [] }
const checked = (reasons: string[]): StarCheck => ({ passed: reasons.length === 0, reasons })

const count = (value: number) => Math.round(value).toLocaleString('en-US')
const seconds = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`)
const percent = (share: number) => `${Math.round(share * 1000) / 10}%`

/** What is wrong with one kind of request, if anything. */
function targetMissed(
  label: string,
  p99Ms: number | null,
  errorRate: number,
  targetMs: number,
  maxErrorRate: number,
): string[] {
  return [
    ...(errorRate > maxErrorRate
      ? [`${label}: ${percent(errorRate)} of requests fail, and under ${percent(maxErrorRate)} may.`]
      : []),
    ...(p99Ms !== null && p99Ms > targetMs
      ? [`${label}: p99 is ${seconds(p99Ms)}, and should be under ${seconds(targetMs)}.`]
      : []),
  ]
}

/** One line, however many fail: the Tests tab has the detail. */
function testReasons({ tests }: Scenario, runs: RequestRun[]): string[] {
  const failed = tests.flatMap((test, i) =>
    runs[i] && judge(test, runs[i]).passed ? [] : [{ number: i + 1, name: test.name }],
  )
  const [first] = failed
  if (!first) return []
  if (failed.length === 1) return [`Test ${first.number} fails: ${first.name}.`]
  const numbers = failed.map((test) => test.number)
  const last = numbers.pop()
  return [`Tests ${numbers.join(', ')} and ${last} fail. Run them on the Tests tab to see why.`]
}

/** Whether messages waited longer than the challenge allows, if it says. */
function late(
  { component, reader }: { component: string; reader?: string },
  waitedS: number,
  { maxQueueWaitS: limit }: Scenario['load'],
) {
  if (limit === undefined || waitedS <= limit) return []
  const what = reader ? `Events in ${component} wait up to ${count(waitedS)} s for ${reader}` : `Messages in ${component} wait up to ${count(waitedS)} s`
  return [`${what}, and should be handled within ${limit} s.`]
}

/** Whether anyone paid twice, where the challenge says nobody may. */
function doubled(result: LoadResult, { chargesOnce }: Scenario['load']): string[] {
  const twice = Math.round(paymentTotals(result.ticks)?.twice ?? 0)
  return chargesOnce && twice > 0
    ? [`${count(twice)} customers are charged twice, and nobody may be.`]
    : []
}

function loadReasons(result: LoadResult, { load }: Scenario): string[] {
  return [
    ...doubled(result, load),
    ...result.errors.map(errorText),
    ...Object.values(result.summary.types).flatMap((type) =>
      targetMissed(type.label, type.p99Ms, type.errorRate, type.targetP99Ms, load.maxErrorRate),
    ),
    ...result.queues.flatMap((queue) => late(queue, queue.oldestS, load)),
  ]
}

const middle = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1] ?? null

/** What still misses its target once the design has had time to recover. */
function stillMissed(result: LoadResult, { load }: Scenario): string[] {
  const after = result.ticks.slice(LOSE_AT_S + RECOVER_S)
  const requests = load.requests.flatMap(({ name, label, p99Ms }) => {
    const seen = after.flatMap((tick) => tick.types?.[name] ?? [])
    if (seen.length === 0) return []
    const errorRate = seen.reduce((sum, item) => sum + item.errorRate, 0) / seen.length
    const p99 = middle(seen.flatMap((item) => (item.p99Ms === null ? [] : [item.p99Ms])))
    return targetMissed(label, p99, errorRate, p99Ms, load.maxErrorRate)
  })
  // A stream's ticks show its slowest reader, so each stream is named once.
  const held = [...new Set(result.queues.map((queue) => queue.component))]
  const messages = held.flatMap((component) => {
    const ages = after.map((tick) => tick.nodes[component]?.oldestS ?? 0)
    return late({ component }, Math.max(0, ...ages), load)
  })
  return [...requests, ...messages]
}

/** The likeliest reason it didn't recover, from what the run shows. */
function cause(input: LoadInput, result: LoadResult): string | null {
  const after = result.ticks.slice(LOSE_AT_S + RECOVER_S)
  const seen = Object.entries(input.models).map(([id, model]) => {
    const ticks = after.flatMap((tick) => tick.nodes[id] ?? [])
    const fleet = model.kind === 'pool' ? model.fleet : undefined
    return { id, fleet, ticks }
  })

  const gone = seen.find((node) => node.ticks.some((tick) => tick.down))
  if (gone) return `${gone.id} has nothing left running.`

  const stale = seen.find(
    (node) =>
      node.fleet && !node.fleet.balancer && node.ticks.some((tick) => (tick.up ?? 0) < (tick.of ?? 0)),
  )
  if (stale) {
    return `${stale.id} has no load balancer in front, so requests still go to servers that are gone.`
  }

  const refusing = seen.find((node) =>
    node.ticks.some((tick) => tick.limit && tick.rejected >= 1),
  )
  const full = seen.find((node) =>
    node.ticks.some((tick) => !tick.limit && tick.utilisation > 1),
  )
  if (!full) return refusing ? `${refusing.id} turns away what is over its limit.` : null
  return full.fleet
    ? `The servers left in ${full.id} can’t carry the traffic.`
    : `${full.id} can’t carry the traffic that is left for it.`
}

function budgetReasons(result: LoadResult, budgetUsd: number): string[] {
  if (!result.cost) return ['Stars need a monthly cost, and only AWS prices are in so far.']
  const { totalUsd } = result.cost
  return totalUsd <= budgetUsd
    ? []
    : [`It costs $${count(totalUsd)} a month, and the budget is $${count(budgetUsd)}.`]
}

const result = (...checks: [StarCheck, StarCheck, StarCheck]): StarResult => {
  const missed = checks.findIndex((check) => !check.passed)
  return { stars: (missed < 0 ? 3 : missed) as StarResult['stars'], checks }
}

export async function judgeStars(
  project: Project,
  scenario: Scenario,
  runners: Runners,
): Promise<StarResult> {
  const budget = scenario.budgetUsd
  if (budget === undefined) throw new Error(`${scenario.title} has no stars.`)
  const judged = judgedProject(project, scenario)

  const runs = await runners.tests(buildJob(judged, scenario))
  const failed = testReasons(scenario, runs)
  if (failed.length > 0) return result(checked(failed), notLooked, notLooked)

  const { profiles, policies } = await runners.profile(buildProfileJob(judged, scenario))
  const usual = await runners.load(buildLoadInput(judged, scenario, profiles, policies))
  const missed = loadReasons(usual, scenario)
  if (missed.length > 0) return result(checked(failed), checked(missed), notLooked)

  const survival: string[] = []
  // One at a time: the worst zone is the one that counts, and one reason is enough.
  for (const zone of ZONES) {
    const broken: Project = {
      ...judged,
      traffic: { ...judged.traffic, durationS: OUTAGE_RUN_S },
      failures: [
        { kind: 'lose-zone', target: zone, atS: LOSE_AT_S, forS: OUTAGE_RUN_S - LOSE_AT_S },
      ],
    }
    const input = buildLoadInput(broken, scenario, profiles, policies)
    const outage = await runners.load(input)
    const still = stillMissed(outage, scenario)
    if (still.length === 0) continue
    const why = cause(input, outage)
    survival.push(
      `Without zone ${zone}, ${RECOVER_S / 60} minutes later: ${still[0]}${why ? ` ${why}` : ''}`,
    )
    break
  }
  return result(
    checked(failed),
    checked(missed),
    checked([...survival, ...budgetReasons(usual, budget)]),
  )
}

/** What is kept about a challenge between visits. */
export const progressSchema = z.object({
  /** The most stars a check has given. */
  best: z.literal([0, 1, 2, 3]),
  /** Whether the stars have been checked at least once: Show solution waits for it. */
  tried: z.boolean(),
  seenSolution: z.boolean(),
  /** Whether the best stars were first earned after seeing the solution. */
  afterSolution: z.boolean(),
})

export type Progress = z.infer<typeof progressSchema>

export const noProgress: Progress = {
  best: 0,
  tried: false,
  seenSolution: false,
  afterSolution: false,
}

export function afterCheck(progress: Progress, stars: Progress['best']): Progress {
  const better = stars > progress.best
  return {
    ...progress,
    tried: true,
    best: better ? stars : progress.best,
    afterSolution: better ? progress.seenSolution : progress.afterSolution,
  }
}

export const afterSolutionShown = (progress: Progress): Progress => ({
  ...progress,
  seenSolution: true,
})
