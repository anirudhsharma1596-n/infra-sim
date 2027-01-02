// The load run. Each simulated second it works out what is working, how much
// reaches each component, what queues or is turned away, and samples 1,000
// journeys for latency. All randomness comes from the seed.
import { availability } from '../cost/availability.ts'
import { monthlyCost, type Usage } from '../cost/cost.ts'
import { hash } from '../hash.ts'
import type { Project } from '../project.ts'
import { createRng } from '../rng.ts'
import { findBottleneck, type Peak, type Refusal, type Slow } from './bottleneck.ts'
import { afterSecond, atSecond, initialBreaker, lets, type BreakerState } from './breaker.ts'
import { partsOf } from './cluster.ts'
import { createConditions, type Lane, type State } from './conditions.ts'
import { hitRatios, type KeyTraffic } from './hitRatio.ts'
import { Histogram } from './histogram.ts'
import { initialLimiter, stepLimiter, type LimiterState } from './limiter.ts'
import { stepQueue, waiting } from './queue.ts'
import { summariseNodes } from './soFar.ts'
import type {
  KeyGroup,
  LoadInput,
  LoadResult,
  NodeModel,
  NodeTick,
  Payments,
  SecondSummary,
  Side,
  Tick,
  TypeSummary,
  Variant,
  Visit,
} from './types.ts'
import { heldMs, stepsOf } from './work.ts'

const JOURNEYS = 1000
/** Messages timed each second, to find how long one takes. */
const TIMED_MESSAGES = 200
/** A message not handled in this time is given out again, so nothing takes longer. */
const VISIBILITY_MS = 30_000
/** A message waiting this long is worth saying so. */
const PILING_S = 5

/** What a queue adds to a journey. */
interface Wait {
  backlogMs: number
  chance: number
  waitMs: number
}

/** Requests a second at this point of the run. `rps` is the peak. */
export function rateAt(
  {
    rps,
    durationS,
    pattern,
  }: Pick<Project['traffic'], 'rps' | 'durationS' | 'pattern'> & {
    mix?: unknown
  },
  second: number,
): number {
  if (pattern === 'ramp') return rps * (0.1 + (0.9 * second) / Math.max(1, durationS - 1))
  if (pattern === 'spike') {
    return second >= durationS * 0.4 && second < durationS * 0.6 ? rps : rps * 0.3
  }
  return rps
}

/** `part` is set for a key that always goes to the same part of a split database. */
const keyOf = (component: string, side: Side, part?: number) =>
  part === undefined ? `${component}|${side}` : `${component}|${side}|${part}`

type PartOf = (component: string, key: string | undefined) => number | undefined

const sidesOf = (model: NodeModel): Side[] =>
  model.kind === 'limit' || model.kind === 'cluster' ? ['read', 'write'] : ['read']

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)

const count = (value: number) => Math.round(value).toLocaleString('en-US')

const laneCapacity = (lane: Lane) => lane.servers / (lane.serviceMs / 1000)

/** Calls to one component, and the leaky buckets they passed on the way. */
interface Counted {
  key: string
  behind: string[]
  times: number
}

/**
 * How often each component is called. What waits on a queue is counted apart.
 * `holding` are the limiters that keep requests and let them out later.
 */
function countVisits(visits: Visit[], partOf: PartOf, holding: ReadonlySet<string>): Counted[] {
  const counts = new Map<string, Counted>()
  const count = (key: string, behind: string[], times = 1) => {
    const name = `${key}@${behind.join()}`
    const seen = counts.get(name)
    if (seen) seen.times += times
    else counts.set(name, { key, behind, times })
  }
  const walk = (visit: Visit, behind: string[]) => {
    if (visit.via) count(keyOf(visit.via, 'read'), behind)
    // A call the NAT gateway dropped never reaches the other side.
    if (!visit.blocked) {
      count(keyOf(visit.component, visit.side, partOf(visit.component, visit.key)), behind)
      if (visit.repeat) count(`repeat:${visit.component}`, behind)
      // The steps it runs of DSA components, added up the same way.
      const steps = stepsOf(visit)
      if (steps) count(`steps:${visit.component}`, behind, steps)
    }
    const below = holding.has(visit.component) ? [...behind, visit.component] : behind
    if (!visit.later) visit.stages.forEach((stage) => stage.forEach((child) => walk(child, below)))
  }
  visits.forEach((visit) => walk(visit, []))
  return [...counts.values()]
}

/** Users itself is the source, not a visit. */
const called = (root: Visit) => root.stages.flat()

/** What one go at some work did with money: the request, or one message. */
interface Money {
  took: boolean
  again: boolean
  /** Every charge that took money carried a key. */
  keyed: boolean
}

/** What these visits took. What waits on a queue is counted apart. */
function moneyOf(visits: Visit[]): Money {
  const money = { took: false, again: false, keyed: true }
  const walk = (visit: Visit) => {
    if (visit.took) {
      money.took = true
      if (visit.again) money.again = true
      if (!visit.keyed) money.keyed = false
    }
    if (!visit.later) visit.stages.forEach((stage) => stage.forEach(walk))
  }
  visits.forEach(walk)
  return money
}

/**
 * For one message, how likely it is that money is taken at all, and that it is
 * taken twice. A message that isn't managed is tried again until it is, and
 * without a key a new try takes the money again.
 */
function afterRetries(attempts: { money: Money; ok: boolean; weight: number }[]) {
  const total = sum(attempts.map((item) => item.weight))
  const share = (test: (item: (typeof attempts)[number]) => boolean) =>
    sum(attempts.filter(test).map((item) => item.weight)) / total

  /** Tries that fail having taken nothing, and so lead to the same again. */
  const nothing = share((item) => !item.ok && !item.money.took)
  if (total <= 0 || nothing >= 1) return { charged: 0, twice: 0 }
  const charged = share((item) => item.money.took) / (1 - nothing)
  const atOnce = share((item) => item.money.again)
  const andAgain = share(
    (item) => !item.ok && item.money.took && !item.money.again && !item.money.keyed,
  )
  return { charged, twice: (atOnce + andAgain * charged) / (1 - nothing) }
}

/** A call a circuit breaker let through, and whether it came to a bad end. */
interface Through {
  breaker: string
  failed: boolean
}

function letThrough(visits: Visit[], models: Record<string, NodeModel>): Through[] {
  const seen: Through[] = []
  const walk = (visit: Visit) => {
    if (models[visit.component]?.kind === 'breaker' && !visit.rejected) {
      seen.push({ breaker: visit.component, failed: !!visit.error })
    }
    if (!visit.later) visit.stages.forEach((stage) => stage.forEach(walk))
  }
  visits.forEach(walk)
  return seen
}

/** One message a path leaves on a queue or a stream, and what handling it takes. */
interface Job {
  /** Where it waits: a queue, or one reader's way through a stream. */
  queue: string
  /** The queue or stream itself. */
  component: string
  /** For a stream, the box reading it. */
  reader?: string
  /** For a stream, the key, when every request uses the same one. */
  key?: string
  consumer: Visit
  /** How many queues lie between it and the user. */
  depth: number
  ok: boolean
  counts: Counted[]
  through: Through[]
}

function jobsOf(
  root: Visit,
  partOf: PartOf,
  holding: ReadonlySet<string>,
  models: Record<string, NodeModel>,
): Job[] {
  const jobs: Job[] = []
  const walk = (visit: Visit, depth: number) => {
    const below = visit.stages.flat()
    if (!visit.later) return below.forEach((child) => walk(child, depth))
    if (visit.rejected) return
    const stream = models[visit.component]?.kind === 'stream'
    for (const consumer of below) {
      jobs.push({
        // Each reader of a stream keeps its own place in it.
        queue: stream ? `${visit.component}>${consumer.component}` : visit.component,
        component: visit.component,
        ...(stream && { reader: consumer.component }),
        ...(stream && visit.key !== undefined && { key: visit.key }),
        consumer,
        depth,
        ok: !consumer.failed && !consumer.rejected,
        counts: countVisits([consumer], partOf, holding),
        through: letThrough([consumer], models),
      })
      walk(consumer, depth + 1)
    }
  }
  walk(root, 0)
  return jobs
}

/** How often a payment provider declines a card or loses an answer. */
type Chance = (component: string, what: 'declined' | 'lost') => number

/** The share of each variant, given what gets turned away and what hits. */
function shares(
  variants: Variant[],
  rejects: Map<string, number>,
  hits: Map<string, number>,
  partOf: PartOf,
  chance: Chance,
): number[] {
  const result = variants.map((variant) => {
    let share = 1
    for (const decision of variant.decisions) {
      if (decision.kind === 'call') {
        const part = partOf(decision.component, decision.key)
        const rejected = rejects.get(keyOf(decision.component, decision.side, part)) ?? 0
        share *= decision.ok ? 1 - rejected : rejected
      } else if (decision.kind === 'chance') {
        const { component, what } = decision
        // How often a box set to fail does so comes with the path.
        const often = what === 'fails' ? (decision.often ?? 0) : chance(component, what)
        share *= decision.happened ? often : 1 - often
      } else {
        const hit = hits.get(decision.group) ?? 0
        share *= decision.hit ? hit : 1 - hit
      }
    }
    return share
  })
  // Short of 1 only when there were too many paths to follow them all.
  const total = result.reduce((sum, share) => sum + share, 0)
  return total > 0 ? result.map((share) => share / total) : result.map((_, i) => (i ? 0 : 1))
}

export function runLoad(input: LoadInput): LoadResult {
  const { traffic, models, profiles, audience, hopMs, timeoutMs } = input
  const rng = createRng(input.seed)
  const name = (id: string) => input.nodes.find((node) => node.id === id)?.name ?? id

  const partOf: PartOf = (component, key) => {
    const model = models[component]
    if (key === undefined || model?.kind !== 'cluster') return undefined
    const parts = partsOf(model.topology)
    return parts > 1 ? hash(key) % parts : undefined
  }
  const chance: Chance = (component, what) => {
    const model = models[component]
    if (model?.kind !== 'pool') return 0
    return (what === 'declined' ? model.declineShare : model.lostShare) ?? 0
  }
  const variantShares = (
    variants: Variant[],
    rejects: Map<string, number>,
    hits: Map<string, number>,
  ) => shares(variants, rejects, hits, partOf, chance)

  /** Leaky buckets: what they send on is not what has just arrived. */
  const holding = new Set(
    Object.entries(models).flatMap(([id, model]) =>
      model.kind === 'limiter' && model.algorithm === 'leaky-bucket' ? [id] : [],
    ),
  )
  /** For each of those, what it sends on for each request it takes in. */
  let flows = new Map<string, number>()
  /** What each limiter remembers from the second before. */
  let limiters = new Map<string, LimiterState>()
  /** Whether each circuit breaker is letting calls through. */
  const breakers = new Map<string, BreakerState>()

  const mixTotal = profiles.reduce((sum, item) => sum + (traffic.mix[item.name] ?? 0), 0)
  const types = profiles.map((profile) => ({
    profile,
    share: mixTotal ? (traffic.mix[profile.name] ?? 0) / mixTotal : 0,
    visits: profile.variants.map((variant) => countVisits(called(variant.root), partOf, holding)),
    jobs: profile.variants.map((variant) => jobsOf(variant.root, partOf, holding, models)),
    money: profile.variants.map((variant) => moneyOf(called(variant.root))),
    through: profile.variants.map((variant) => letThrough(called(variant.root), models)),
    histogram: new Histogram(),
    offered: 0,
    errors: 0,
    /** Time spent in each component across sampled journeys. */
    spent: new Map<string, number>(),
  }))
  const groups = new Map<string, KeyGroup>(
    profiles.flatMap((profile) => profile.groups.map((group) => [group.id, group] as const)),
  )

  const conditions = createConditions(input)

  /** Whether any path takes money, so that it is worth counting. */
  const takesMoney = types.some(
    ({ money, jobs }) =>
      money.some((item) => item.took) ||
      jobs.flat().some((job) => moneyOf([job.consumer]).took),
  )

  /** What becomes of the money taken for what arrives in one second. */
  function paymentsFor(rate: number, parts: number[][], arrivals: Map<string, number>): Payments {
    const result = { charged: 0, twice: 0, toldFailed: 0 }
    types.forEach(({ share, money, profile }, t) => {
      parts[t]!.forEach((part, v) => {
        const requests = rate * share * part
        if (money[v]!.took) result.charged += requests
        if (money[v]!.again) result.twice += requests
        if (money[v]!.took && !profile.variants[v]!.ok) result.toldFailed += requests
      })
    })
    // Money taken for messages: each is tried until it is managed.
    for (const queue of queues) {
      const attempts = messagesOn(queue, parts).map(({ job, weight }) => ({
        money: moneyOf([job.consumer]),
        ok: job.ok,
        weight,
      }))
      const messages = putOn(inboxes.get(queue)!.component, arrivals, rejects)
      const { charged, twice } = afterRetries(attempts)
      result.charged += messages * charged
      result.twice += messages * twice
    }
    return result
  }

  /** The time these steps of DSA components take a server. */
  const stepsMs = (steps: number) => steps * (input.stepMs ?? 0)

  /** For each request reaching a component, its time in DSA components. */
  function workMs(id: string, arrivals: Map<string, number>) {
    const steps = arrivals.get(`steps:${id}`)
    return steps ? stepsMs(steps / arrivals.get(keyOf(id, 'read'))!) : 0
  }

  /** How long one run of each function took on average, the second before. */
  const runMs = new Map<string, number>()

  /** The time a component takes on one request, when nothing queues. */
  function ownMs(visit: Visit): number {
    const model = models[visit.component]
    if (!model) return 0
    if (model.kind === 'cluster') return visit.side === 'write' ? model.writeMs : model.readMs
    return model.serviceMs + stepsMs(stepsOf(visit))
  }

  /** The wire between two components. A call to a breaker never leaves its server. */
  const hopTo = (from: string, to: string) =>
    models[to]?.kind === 'breaker' ? 0 : hopMs + crossing(from, to)

  /** The time a visit takes with no queues: itself, then each stage's slowest call. */
  function nominalMs(visit: Visit): number {
    if (visit.rejected) return 0
    // Sending a message on doesn't wait for what becomes of it.
    const waitedFor = visit.later || visit.push ? [] : visit.stages
    const ms = waitedFor.reduce(
      (total, stage) =>
        total +
        Math.max(
          ...stage.map((child) => 2 * hopTo(visit.component, child.component) + nominalMs(child)),
        ),
      ownMs(visit),
    )
    const model = models[visit.component]
    // A function is stopped at its time limit, and then holds nothing.
    return model?.kind === 'function' ? Math.min(ms, model.timeoutMs) : ms
  }

  // Before any journeys are sampled, work out how long each function's run is.
  {
    const seen = new Map<string, { total: number; weight: number }>()
    for (const { profile, share } of types) {
      const walk = (visit: Visit) => {
        if (models[visit.component]?.kind === 'function' && !visit.rejected) {
          const sofar = seen.get(visit.component) ?? { total: 0, weight: 0 }
          sofar.total += share * nominalMs(visit)
          sofar.weight += share
          seen.set(visit.component, sofar)
        }
        visit.stages.forEach((stage) => stage.forEach(walk))
      }
      // The first path is the one where everything works.
      if (profile.variants[0]) walk(profile.variants[0].root)
    }
    for (const [id, { total, weight }] of seen) {
      if (weight > 0) runMs.set(id, total / weight)
    }
  }

  /** Queues, those nearest the user first, so that each is filled before it is emptied. */
  const queues = (() => {
    const depths = new Map<string, number>()
    for (const { jobs } of types) {
      for (const { queue, depth } of jobs.flat()) {
        depths.set(queue, Math.max(depth, depths.get(queue) ?? 0))
      }
    }
    return [...depths].sort((a, b) => a[1] - b[1]).map(([id]) => id)
  })()

  /** What each of those is: the component, and for a stream who reads it. */
  const inboxes = new Map(
    queues.map((id) => {
      const held = types.flatMap(({ jobs }) => jobs.flat()).filter((job) => job.queue === id)
      const { component, reader } = held[0]!
      const model = models[component]
      // Events with different keys use every partition. With the same keys
      // every time, only the partitions those keys go to.
      const sameKey = held.every((job) => job.key !== undefined)
      let atOnce = model?.kind === 'queue' ? model.concurrency : 0
      if (model?.kind === 'stream') {
        const used = new Set(held.map((job) => hash(job.key ?? '') % model.partitions))
        atOnce = sameKey ? used.size : model.partitions
      }
      return [id, { component, reader, sameKey, atOnce }] as const
    }),
  )
  /** "queue", or "stream for app2". */
  const inboxName = (id: string) => {
    const { component, reader } = inboxes.get(id)!
    return reader ? `${name(component)} for ${name(reader)}` : name(component)
  }

  /** Messages waiting on each queue. */
  const waitingOn = new Map<string, number>()
  /** How long handling one message takes, going by the second before. */
  const messageMs = new Map<string, number>()

  /** Each kind of message a queue holds, by how often it is put there. */
  function messagesOn(queue: string, parts: number[][]) {
    return types.flatMap(({ share, jobs }, t) =>
      jobs.flatMap((list, v) =>
        list.flatMap((job) =>
          job.queue === queue && share * parts[t]![v]! > 0
            ? [{ job, weight: share * parts[t]![v]! }]
            : [],
        ),
      ),
    )
  }

  /** Moves each breaker on, going by the calls it let through this second. */
  function moveBreakers(rate: number, parts: number[][], arrivals: Map<string, number>) {
    const seen = new Map<string, { passed: number; failed: number }>()
    const note = (calls: Through[], times: number) => {
      for (const { breaker, failed } of calls) {
        const total = seen.get(breaker) ?? { passed: 0, failed: 0 }
        total.passed += times
        if (failed) total.failed += times
        seen.set(breaker, total)
      }
    }
    types.forEach(({ share, through }, t) => {
      parts[t]!.forEach((part, v) => note(through[v]!, rate * share * part))
    })
    for (const queue of queues) {
      const { component } = inboxes.get(queue)!
      const flow = flowOf(queue, putOn(component, arrivals, rejects), parts)
      for (const { job, weight } of flow.messages) {
        note(job.through, (flow.attempted * weight) / flow.total)
      }
    }

    for (const [id, model] of Object.entries(models)) {
      if (model.kind !== 'breaker') continue
      const before = breakers.get(id)!
      const calls = seen.get(id) ?? { passed: 0, failed: 0 }
      const after = afterSecond(model, before, calls, second)
      breakers.set(id, after)
      // Trying again and finding it still down isn't news.
      if (before.phase === 'closed' && after.phase === 'open') {
        conditions.events.push({
          second,
          text: `${name(id)} opened: ${Math.round((100 * calls.failed) / calls.passed)}% of the calls it let through failed. It stops calling for ${model.openS} s.`,
        })
      } else if (before.phase === 'half-open' && after.phase === 'closed') {
        conditions.events.push({
          second,
          text: `${name(id)} closed: the calls it tried worked, so it lets everything through again.`,
        })
      }
    }
  }

  /** What a queue's consumer gets through in one second. */
  function flowOf(id: string, incoming: number, parts: number[][]) {
    const messages = messagesOn(id, parts)
    const total = sum(messages.map((message) => message.weight))
    const capacity = inboxes.get(id)!.atOnce / (Math.max(1, messageMs.get(id) ?? 1) / 1000)
    const attempted = total ? Math.min((waitingOn.get(id) ?? 0) + incoming, capacity) : 0
    const succeeded = sum(messages.map((item) => (item.job.ok ? item.weight : 0)))
    return { messages, total, capacity, attempted, success: total ? succeeded / total : 0 }
  }

  const partsFor = (rejects: Map<string, number>, hits: Map<string, number>) =>
    types.map(({ profile }) => variantShares(profile.variants, rejects, hits))

  // Until messages have been timed, take each to need what it would with no waiting.
  for (const queue of queues) {
    const everything = types.map(({ jobs }) => jobs.map(() => 1))
    const messages = messagesOn(queue, everything)
    const done = messages.filter((item) => item.job.ok)
    const timed = done.length ? done : messages
    const ms = sum(timed.map((item) => nominalMs(item.job.consumer))) / (timed.length || 1)
    messageMs.set(queue, ms + 2 * hopMs)
  }

  /** Hit ratios for the lookups that reach each cache at these rates. */
  function hitsFor(
    rate: number,
    rejects: Map<string, number>,
    hits: Map<string, number>,
    second?: number,
  ) {
    const lookups = new Map<string, number>()
    for (const { profile, share } of types) {
      variantShares(profile.variants, rejects, hits).forEach((part, i) => {
        for (const decision of profile.variants[i]!.decisions) {
          if (decision.kind !== 'lookup') continue
          lookups.set(decision.group, (lookups.get(decision.group) ?? 0) + rate * share * part)
        }
      })
    }

    const stores = new Map<string, { holder: string; traffic: KeyTraffic[] }>()
    for (const group of groups.values()) {
      if (!group.filled) continue
      const model = models[group.holder]
      const servers = states.get(group.holder)?.up ?? (model?.kind === 'pool' ? model.instances : 1)
      const instances = group.inMemory ? Math.max(1, servers) : 1
      const storeName = `${group.holder}|${group.inMemory}`
      let store = stores.get(storeName)
      if (!store) stores.set(storeName, (store = { holder: group.holder, traffic: [] }))
      store.traffic.push({
        id: group.id,
        lookupsPerSecond: (lookups.get(group.id) ?? 0) / instances,
        keys: (group.items && audience[group.items]) || 1,
        skew: audience.skew,
        ttlSeconds: longest(group, model),
        warmSeconds: second === undefined ? undefined : conditions.emptiedFor(group.holder, second),
        efficiency: input.policies?.efficiency[group.id],
      })
    }

    const result = new Map<string, number>()
    for (const { holder, traffic } of stores.values()) {
      const model = models[holder]
      const room = model?.kind === 'pool' ? model.memoryItems : 0
      for (const [id, ratio] of hitRatios(traffic, room)) result.set(id, ratio)
    }
    return result
  }

  /** How long an item is kept: what the code asked for, within the CDN's TTL. */
  function longest(group: KeyGroup, model: NodeModel | undefined) {
    const cap = model?.kind === 'pool' ? model.ttlSeconds : undefined
    if (cap === undefined) return group.ttlSeconds
    return Math.min(group.ttlSeconds ?? cap, cap)
  }

  /** Limiters that have turned something away. */
  const limited = new Set<string>()
  let states = new Map<string, State>()
  let second = 0
  let backlog = new Map<string, number>()
  let rejects = new Map<string, number>()
  let hits = new Map<string, number>()
  const peaks = new Map<string, Peak>()
  /** The worst shortage of connections seen. */
  let refusal: Refusal | undefined
  const total = new Histogram()
  const ticks: Tick[] = []
  let busiest = { rate: -1, hits }

  /** Requests a second reaching each component, after what was turned away. */
  function arrivalsFor(rate: number) {
    // A hit changes how many lookups reach the next cache along, so a few passes
    // settle the ratios.
    for (let pass = 0; pass < 3; pass++) hits = hitsFor(rate, rejects, hits, second)
    return visitsAt(rate, rejects, hits)
  }

  function visitsAt(rate: number, rejects: Map<string, number>, hits: Map<string, number>) {
    const arrivals = new Map<string, number>()
    const add = (counts: Counted[], rate: number) => {
      for (const { key, behind, times } of counts) {
        const flow = behind.reduce((factor, id) => factor * (flows.get(id) ?? 1), 1)
        arrivals.set(key, (arrivals.get(key) ?? 0) + rate * times * flow)
      }
    }
    const parts = partsFor(rejects, hits)
    types.forEach(({ share, visits }, t) => {
      parts[t]!.forEach((part, v) => add(visits[v]!, rate * share * part))
    })
    // Then what the consumers do with the messages they are able to take.
    for (const queue of queues) {
      const { component } = inboxes.get(queue)!
      const flow = flowOf(queue, putOn(component, arrivals, rejects), parts)
      for (const { job, weight } of flow.messages) {
        add(job.counts, (flow.attempted * weight) / flow.total)
      }
    }
    return arrivals
  }

  /** Messages a second that get onto a queue or a stream. */
  function putOn(id: string, arrivals: Map<string, number>, rejects: Map<string, number>) {
    const key = keyOf(id, 'read')
    return (arrivals.get(key) ?? 0) * (1 - (rejects.get(key) ?? 0))
  }

  /** One second of one queue. */
  function serve(key: string, lane: Lane, arrivals: number) {
    const name = `${key}|${lane.key}`
    const capacity = laneCapacity(lane)
    // What was waiting at a server that is gone went with it.
    const before = lane.servers ? (backlog.get(name) ?? 0) : 0
    const step = stepQueue(before, arrivals, capacity, lane.queueMax)
    const share = arrivals > 0 ? Math.min(1, step.rejected / arrivals) : 0
    return { lane, name, arrivals, capacity, ...step, share }
  }

  /** What one component turns away this second, and what is left waiting. */
  function queueFor(id: string, model: NodeModel, side: Side, arrivals: Map<string, number>) {
    const state = states.get(id)!
    const key = keyOf(id, side)
    const spread = arrivals.get(key) ?? 0

    if (model.kind === 'limiter') {
      const before = limiters.get(id) ?? initialLimiter(model)
      const { passed, rejected, state: after } = stepLimiter(model, before, spread, second)
      return {
        asked: spread,
        rejected,
        share: spread > 0 ? Math.min(1, rejected / spread) : 0,
        parts: [],
        capacity: model.rps,
        reaching: spread,
        lanes: [],
        limiter: { passed, state: after },
      }
    }

    if (model.kind === 'breaker') {
      const state = breakers.get(id)!
      const passed = lets(model, state, spread)
      return {
        asked: spread,
        rejected: spread - passed,
        // An open one refuses whatever comes, even before anything has.
        share: spread > 0 ? 1 - passed / spread : state.phase === 'open' ? 1 : 0,
        parts: [],
        capacity: Infinity,
        reaching: spread,
        lanes: [],
      }
    }

    if (model.kind === 'queue') {
      // A queue takes whatever is put on it.
      const capacity = model.concurrency / ((messageMs.get(id) ?? 1000) / 1000)
      return { asked: spread, rejected: 0, share: 0, parts: [], capacity, reaching: spread, lanes: [] }
    }

    if (model.kind === 'limit' || model.kind === 'function' || model.kind === 'stream') {
      // So many can run at once, and each holds its place until it has finished.
      const capacity =
        model.kind === 'function'
          ? model.concurrency / ((runMs.get(id) ?? state.serviceMs + workMs(id, arrivals)) / 1000)
          : model.kind === 'stream'
            ? model.rps
            : side === 'write'
              ? model.writeRps
              : model.readRps
      const rejected = state.lost ? spread : stepQueue(0, spread, capacity, 0).rejected
      const share = spread > 0 ? Math.min(1, rejected / spread) : state.lost
      const reaching = state.lost ? 0 : spread
      return { asked: spread, rejected, share, parts: [], capacity, reaching, lanes: [] }
    }

    if (model.kind === 'cluster') {
      const { lanes, lost } = state.sides![side]
      const pooled = lanes.length === 1
      // Keys that differ are spread evenly. A shared key always goes to its own part.
      const asked = lost.map(
        (_, part) => spread / lost.length + (arrivals.get(keyOf(id, side, part)) ?? 0),
      )
      const reachable = asked.map((value, part) => value * (1 - lost[part]!))
      const queued = lanes.map((lane, i) =>
        serve(key, lane, pooled ? sum(reachable) : reachable[i]!),
      )
      const parts = lost.map(
        (gone, part) => gone + (1 - gone) * queued[pooled ? 0 : part]!.share,
      )
      return {
        asked: sum(asked),
        rejected: sum(asked.map((value, part) => value * parts[part]!)),
        /** For a key that differs from request to request. */
        share: sum(parts) / parts.length,
        parts,
        capacity: sum(queued.map((item) => item.capacity)),
        reaching: sum(reachable),
        lanes: queued,
      }
    }

    // A provider's rate limit turns requests away before they reach a server.
    // (Only a pool of servers is left by now.)
    const limited = Math.max(0, spread - (model.maxRps ?? Infinity))
    const live = (spread - limited) * (1 - state.lost)
    // Running DSA components, each request holds its place for longer.
    const work = workMs(id, arrivals)
    const slower = work && model.serviceMs ? heldMs(model, work) / model.serviceMs : 1
    const lanes = state.lanes.map((lane) =>
      serve(key, { ...lane, serviceMs: lane.serviceMs * slower }, live * lane.share),
    )
    const rejected =
      limited + (spread - limited) * state.lost + sum(lanes.map((lane) => lane.rejected))
    return {
      asked: spread,
      rejected,
      share: spread > 0 ? Math.min(1, rejected / spread) : state.lost,
      parts: [],
      capacity: Math.min(sum(lanes.map((lane) => lane.capacity)), model.maxRps ?? Infinity),
      // What goes to a server that is gone is no load on the others.
      reaching: spread * (1 - state.lost),
      lanes,
    }
  }

  /** Records the share turned away, for each kind of key. */
  function turnAway(into: Map<string, number>, id: string, side: Side, step: Step) {
    into.set(keyOf(id, side), step.share)
    step.parts.forEach((share, part) => into.set(keyOf(id, side, part), share))
  }

  type Step = ReturnType<typeof queueFor>

  /** What a leaky bucket sends on, for each request it takes in this second. */
  function flowThrough(into: Map<string, number>, id: string, step: Step) {
    const { limiter, asked, rejected } = step
    if (!limiter || !holding.has(id)) return
    into.set(id, asked > rejected ? limiter.passed / (asked - rejected) : 0)
  }

  /**
   * The share each component would turn away. Leaves the queues as they are.
   */
  function turnedAway(arrivals: Map<string, number>) {
    const result = new Map<string, number>()
    const sentOn = new Map<string, number>()
    for (const [id, model] of Object.entries(models)) {
      for (const side of sidesOf(model)) {
        const step = queueFor(id, model, side, arrivals)
        turnAway(result, id, side, step)
        flowThrough(sentOn, id, step)
      }
    }
    if (input.network) {
      result.set(keyOf(input.network.id, 'read'), conditions.natDown(second) ? 1 : 0)
    }
    return { result, sentOn }
  }

  /**
   * What one component turns away never reaches the next, and a fallback can add
   * load somewhere else. So try the second until the answer stops moving,
   * starting from the last second's.
   */
  function settledArrivals(rate: number) {
    let arrivals = arrivalsFor(rate)
    for (let round = 0; round < 8; round++) {
      const { result, sentOn } = turnedAway(arrivals)
      const moved =
        [...result].some(([key, share]) => Math.abs(share - (rejects.get(key) ?? 0)) > 1e-3) ||
        [...sentOn].some(([id, flow]) => Math.abs(flow - (flows.get(id) ?? 1)) > 1e-3)
      rejects = result
      flows = sentOn
      if (!moved) break
      arrivals = arrivalsFor(rate)
    }
    return arrivals
  }

  /** What is kept about each queue as the run goes on. */
  const history = new Map(
    queues.map((id) => [
      id,
      {
        /** Messages put on by the end of each second, and handled so far. */
        put: [] as number[],
        handled: 0,
        /** The first second whose messages aren't all handled. */
        oldest: 0,
        peak: 0,
        oldestS: 0,
        arrivals: 0,
        capacity: Infinity,
        piling: false,
        left: 0,
      },
    ]),
  )

  /** Moves a queue on by one second, and returns what to show for it. */
  function advanceQueue(id: string, incoming: number, parts: number[][]): NodeTick {
    const flow = flowOf(id, incoming, parts)
    const seen = history.get(id)!
    const done = flow.attempted * flow.success
    const left = Math.max(0, (waitingOn.get(id) ?? 0) + incoming - done)
    // Less than half a message is the rounding of a model, not a message.
    seen.left = left < 0.5 ? 0 : left
    waitingOn.set(id, left)
    seen.put.push((seen.put.at(-1) ?? 0) + incoming)
    seen.handled += done
    while (seen.oldest < second && seen.put[seen.oldest]! <= seen.handled + 0.5) seen.oldest++
    const age = seen.left ? second - seen.oldest : 0

    seen.peak = Math.max(seen.peak, seen.left)
    seen.oldestS = Math.max(seen.oldestS, age)
    seen.arrivals = Math.max(seen.arrivals, incoming)
    if (seen.left) seen.capacity = Math.min(seen.capacity, flow.capacity * flow.success)
    if (!seen.piling && age >= PILING_S) {
      seen.piling = true
      conditions.events.push({
        second,
        text: `Messages are piling up in ${inboxName(id)}: ${count(seen.left)} are waiting.`,
      })
    } else if (seen.piling && !seen.left) {
      seen.piling = false
      conditions.events.push({ second, text: `${inboxName(id)} has caught up.` })
    }

    return {
      arrivals: incoming,
      utilisation: flow.capacity > 0 ? incoming / flow.capacity : 0,
      queue: seen.left,
      rejected: 0,
      oldestS: age,
    }
  }

  /** Times a sample of each queue's messages, for the next second. */
  function timeMessages(parts: number[][], sampled: Parameters<typeof journey>[1]) {
    for (const queue of queues) {
      const messages = messagesOn(queue, parts)
      const done = messages.filter((item) => item.job.ok)
      const timed = done.length ? done : messages
      const total = sum(timed.map((item) => item.weight))
      if (!total) continue
      let ms = 0
      for (let i = 0; i < TIMED_MESSAGES; i++) {
        let pick = rng() * total
        let index = 0
        while (index < timed.length - 1 && (pick -= timed[index]!.weight) >= 0) index++
        const { consumer, component } = timed[index]!.job
        const hop = hopMs + crossing(component, consumer.component)
        ms += Math.min(2 * hop + whole(consumer, sampled), VISIBILITY_MS)
      }
      messageMs.set(queue, ms / TIMED_MESSAGES)
    }
  }

  const duration = Math.max(1, Math.floor(traffic.durationS))
  /** How many of those seconds are worked out. */
  const end = Math.min(duration, input.untilS ?? duration)
  // Once the learner sets the traffic, the pattern no longer applies.
  const settings = (input.changes ?? [])
    .flatMap((change) => (change.kind === 'traffic' ? [change] : []))
    .sort((a, b) => a.atS - b.atS)
  let lastArrivals = new Map<string, number>()
  for (second = 0; second < end; second++) {
    const set = settings.findLast((change) => change.atS <= second)
    const rate = set ? set.rps : rateAt(traffic, second)
    states = conditions.at(
      second,
      (id) => lastArrivals.get(keyOf(id, 'read')) ?? 0,
      (id) => {
        const model = models[id]
        const work = workMs(id, lastArrivals)
        return model?.kind === 'pool' && work ? heldMs(model, work) : undefined
      },
    )
    for (const [id, model] of Object.entries(models)) {
      if (model.kind !== 'breaker') continue
      breakers.set(id, atSecond(model, breakers.get(id) ?? initialBreaker, second))
    }
    const arrivals = settledArrivals(rate)
    lastArrivals = arrivals

    // Queues.
    rejects = new Map()
    const waits = new Map<string, Wait>()
    /** Share each queue turns away, for choosing where a journey goes. */
    const full = new Map<string, number>()
    const nextBacklog = new Map<string, number>()
    const nextLimiters = new Map<string, LimiterState>()
    const nodes: Record<string, NodeTick> = {}
    for (const [id, model] of Object.entries(models)) {
      const state = states.get(id)!
      const node: NodeTick = {
        arrivals: 0,
        utilisation: 0,
        queue: 0,
        rejected: 0,
        ...(state.up !== undefined && { up: state.up, of: state.of }),
        ...(state.lost >= 1 && { down: true }),
      }
      if (state.refused && state.refused.wanted > (refusal?.wanted ?? 0)) {
        refusal = { component: id, ...state.refused }
      }
      // A queue is moved on below, once what can fail this second is known.
      if (model.kind === 'queue') continue
      for (const side of sidesOf(model)) {
        const key = keyOf(id, side)
        const step = queueFor(id, model, side, arrivals)
        const { asked, capacity, reaching } = step
        const share = asked > 0 ? Math.min(1, step.rejected / asked) : step.share
        turnAway(rejects, id, side, step)
        node.arrivals += asked
        node.rejected += step.rejected
        if (step.limiter && model.kind === 'limiter') {
          const { state: after } = step.limiter
          nextLimiters.set(id, after)
          node.queue = after.waiting
          node.limit = true
          waits.set(key, { backlogMs: (after.waiting / model.rps) * 1000, chance: 0, waitMs: 0 })
          if (step.rejected >= 1 && !limited.has(id)) {
            limited.add(id)
            conditions.events.push({
              second,
              text: `${name(id)} began turning requests away: more asked than its limit of ${count(model.rps)} a second.`,
            })
          }
        }

        if (model.kind === 'breaker') {
          // It has no size, so it is never busy.
          node.breaker = breakers.get(id)!.phase
          continue
        }

        // The busiest queue speaks for the component.
        let busiest: Pick<Peak, 'arrivals' | 'capacity' | 'isSlow' | 'isHot'> = {
          arrivals: reaching,
          capacity,
        }
        for (const { lane, name, arrivals: sent, capacity: room, ...queued } of step.lanes) {
          nextBacklog.set(name, queued.backlog)
          full.set(name, queued.share)
          if (!lane.servers) continue
          const wait = waiting(lane.servers, sent, lane.serviceMs / 1000)
          waits.set(name, {
            backlogMs: (queued.backlog / room) * 1000,
            chance: wait.chance,
            waitMs: wait.seconds * 1000,
          })
          node.queue += queued.backlog + Math.min(sent, room) * wait.chance * wait.seconds
          if (lane.isSlow && sent / room > reaching / capacity) {
            busiest = { arrivals: sent, capacity: room, isSlow: true }
          }
          // A shard with far more than its share is what gives out first.
          if (model.kind === 'cluster' && sent / room > (1.2 * reaching) / capacity) {
            if (sent / room > busiest.arrivals / busiest.capacity) {
              busiest = { arrivals: sent, capacity: room, isHot: true }
            }
          }
        }
        // A side nothing uses may have no capacity at all, and nor has what is down.
        if (busiest.arrivals <= 0 || busiest.capacity <= 0) continue
        node.utilisation = Math.max(node.utilisation, busiest.arrivals / busiest.capacity)

        const peak = peaks.get(key)
        const load = busiest.arrivals / busiest.capacity
        const worse = !peak || load > peak.arrivals / peak.capacity
        if (worse || (load === peak.arrivals / peak.capacity && share > peak.rejected)) {
          peaks.set(key, { component: id, side, ...busiest, rejected: share })
        }
      }
      nodes[id] = node
    }
    backlog = nextBacklog
    limiters = nextLimiters
    if (input.network) {
      const key = keyOf(input.network.id, 'read')
      rejects.set(key, conditions.natDown(second) ? 1 : 0)
    }

    const parts = partsFor(rejects, hits)
    moveBreakers(rate, parts, arrivals)
    for (const id of queues) {
      const { component } = inboxes.get(id)!
      const tick = advanceQueue(id, putOn(component, arrivals, rejects), parts)
      // A stream is already here, with what its brokers took. All its readers
      // are shown together: what waits for any of them, and the longest.
      const own = nodes[component]
      nodes[component] = own
        ? {
            ...own,
            queue: own.queue + tick.queue,
            oldestS: Math.max(own.oldestS ?? 0, tick.oldestS ?? 0),
          }
        : tick
    }
    // A queue nothing is ever put on still has its place on the canvas.
    for (const [id, model] of Object.entries(models)) {
      if (model.kind === 'queue') {
        nodes[id] ??= { arrivals: 0, utilisation: 0, queue: 0, rejected: 0, oldestS: 0 }
      }
    }
    for (const [id, node] of Object.entries(nodes)) {
      const repeats = arrivals.get(`repeat:${id}`)
      if (repeats) node.repeats = repeats
    }

    // Journeys, using this second's rejections.
    const runs = new Map<string, { total: number; count: number }>()
    const tickLatency = new Histogram()
    const tickTypes: Record<string, SecondSummary> = {}
    let answered = 0
    let failed = 0
    for (const type of types) {
      const { profile, share } = type
      const offered = rate * share
      if (share === 0) continue
      const part = variantShares(profile.variants, rejects, hits)
      const good = part.map((value, i) => (profile.variants[i]!.ok ? value : 0))
      const okShare = good.reduce((sum, value) => sum + value, 0)

      let errorRate = 1
      const typeLatency = new Histogram()
      if (okShare > 0) {
        const journeys = Math.max(1, Math.round(JOURNEYS * share))
        const weight = (offered * okShare) / journeys
        let late = 0
        for (let i = 0; i < journeys; i++) {
          let pick = rng() * okShare
          let index = 0
          while (index < good.length - 1 && (pick -= good[index]!) >= 0) index++
          const [ms] = journey(profile.variants[index]!.root, { waits, full, runs }, type.spent)
          if (ms > timeoutMs) {
            late++
            continue
          }
          tickLatency.add(ms, weight)
          typeLatency.add(ms, weight)
          type.histogram.add(ms, weight)
          total.add(ms, weight)
        }
        errorRate = Math.max(0, 1 - okShare) + okShare * (late / journeys)
      }
      const target = input.requests.find((item) => item.name === profile.name)
      if (target) {
        const p99Ms = typeLatency.percentile(0.99)
        const fast = p99Ms !== null && p99Ms <= target.p99Ms
        const meets = fast && errorRate < input.maxErrorRate
        tickTypes[profile.name] = { p99Ms, errorRate, meets }
      }
      type.offered += offered
      type.errors += offered * errorRate
      answered += offered * (1 - errorRate)
      failed += offered * errorRate
    }
    timeMessages(parts, { waits, full, runs })
    for (const [id, { total, count }] of runs) runMs.set(id, total / count)

    ticks.push({
      second,
      offered: rate,
      throughput: answered,
      errorRate: answered + failed > 0 ? failed / (answered + failed) : 0,
      ...tickLatency.latency(),
      nodes,
      types: tickTypes,
      ...(takesMoney && { payments: paymentsFor(rate, parts, arrivals) }),
    })
    if (rate >= busiest.rate) busiest = { rate, hits }
  }

  /** Each DSA component that is run, once for each box that runs it. */
  function workDone(): NonNullable<LoadResult['work']> {
    const found = new Map<string, NonNullable<LoadResult['work']>[number]>()
    const walk = (visit: Visit) => {
      for (const item of visit.work ?? []) {
        if (!item.steps) continue
        const key = `${visit.component}|${item.component}`
        found.set(key, { ...item, caller: visit.component, ms: stepsMs(item.steps) })
      }
      visit.stages.forEach((stage) => stage.forEach(walk))
    }
    profiles.forEach((profile) => profile.variants.forEach((variant) => walk(variant.root)))
    return [...found.values()]
  }

  /** The queue a sampled request joins. */
  function laneFor(lanes: Lane[], key: string, full: Map<string, number>) {
    if (lanes.length < 2) return lanes[0]
    const weights = lanes.map((lane) => lane.share * (1 - (full.get(`${key}|${lane.key}`) ?? 0)))
    let pick = rng() * weights.reduce((sum, weight) => sum + weight, 0)
    let index = 0
    while (index < lanes.length - 1 && (pick -= weights[index]!) >= 0) index++
    return lanes[index]
  }

  /** How long a sampled visit takes in all, also what is done after the answer. */
  function whole(visit: Visit, queues: Parameters<typeof journey>[1]): number {
    const [waited, after] = journey(visit, queues, new Map())
    return waited + after
  }

  /**
   * The time one sampled request takes: what is waited for, and what is done
   * after the user has their answer, once a person has been asked.
   */
  function journey(
    visit: Visit,
    queues: {
      waits: Map<string, Wait>
      full: Map<string, number>
      runs: Map<string, { total: number; count: number }>
    },
    spent: Map<string, number>,
  ): [waited: number, after: number] {
    if (visit.rejected) return [0, 0]
    let ms = 0
    const model = models[visit.component]
    const state = states.get(visit.component)
    if (model && state) {
      const key = keyOf(visit.component, visit.side)
      const lanes = state.sides?.[visit.side].lanes ?? state.lanes
      const part = partOf(visit.component, visit.key)
      const own = part !== undefined && lanes.length > 1
      const lane = own ? lanes[part] : laneFor(lanes, key, queues.full)
      ms = lane?.serviceMs ?? state.serviceMs
      if (lane?.mixed) {
        const { slowShare, slowMs, usualMs } = lane.mixed
        ms = rng() < slowShare ? slowMs : usualMs
      }
      // Its DSA components take as much longer as the rest on a slow server.
      const steps = stepsOf(visit)
      const work = steps ? stepsMs(steps) * ('serviceMs' in model ? ms / model.serviceMs : 1) : 0
      if (model.spread > 0) {
        const normal = Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng())
        // Log-normal, keeping the mean.
        ms *= Math.exp(model.spread * normal - model.spread ** 2 / 2)
      }
      ms += work
      if (model.kind === 'limiter') ms += queues.waits.get(key)?.backlogMs ?? 0
      const wait = lane && queues.waits.get(`${key}|${lane.key}`)
      if (wait) {
        ms += wait.backlogMs
        if (rng() < wait.chance) ms += -Math.log(1 - rng()) * wait.waitMs
      }
      spent.set(visit.component, (spent.get(visit.component) ?? 0) + ms)
    }
    let below = 0
    let after = 0
    for (const stage of visit.later || visit.push ? [] : visit.stages) {
      let longest = 0
      let longestAfter = 0
      for (const child of stage) {
        const hop = hopTo(visit.component, child.component)
        // Nobody is waiting for it, so it isn't why a request was slow.
        const [waited, rest] = journey(child, queues, child.after ? new Map() : spent)
        // Failing after the answer doesn't fail what the user asked.
        const later = child.after ? 2 * hop + waited + rest : rest
        if (!child.after) longest = Math.max(longest, 2 * hop + waited)
        if (Number.isFinite(later)) longestAfter = Math.max(longestAfter, later)
      }
      below += longest
      after += longestAfter
    }
    // A gateway that gives up loses the request, however long it then takes.
    if (model?.kind === 'pool' && model.timeoutMs !== undefined && below > model.timeoutMs) {
      return [Infinity, 0]
    }
    if (model?.kind === 'function') {
      // Waiting for a person isn't running: the run is saved and carried on.
      const limit = model.timeoutMs
      const run = queues.runs.get(visit.component) ?? { total: 0, count: 0 }
      const waited = visit.timedOut ? limit : Math.min(ms + below, limit)
      run.total += waited + Math.min(after, limit)
      run.count += 1
      queues.runs.set(visit.component, run)
      // Stopped at its limit on this path anyway, and the caller has seen to it.
      if (visit.timedOut) return [limit, 0]
      if (ms + below > limit) return [Infinity, 0]
    }
    return [ms + below, after]
  }

  /** Extra delay, on average, when a call can cross zones. */
  function crossing(from: string, to: string): number {
    const zones = input.zones
    if (!zones || !(from in zones) || !(to in zones)) return 0
    const spread = Math.max(zones[from]!, zones[to]!)
    return (input.crossZoneMs ?? 0) * (1 - 1 / spread)
  }

  /** What a month at the average rate costs, with every part working. */
  function billFor(billing: NonNullable<LoadInput['billing']>) {
    const rate = billing.averageRps
    const usage = new Map<string, Usage>()
    const of = (id: string) => {
      let item = usage.get(id)
      if (!item) {
        item = { readsPerS: 0, writesPerS: 0, toUsersKbPerS: 0, throughKbPerS: 0 }
        usage.set(id, item)
      }
      return item
    }

    const none = new Map<string, number>()
    const hitRatio = steadyHits(rate)
    /** The models a chat was sent to. */
    const chatted = new Set<string>()
    for (const { profile, share } of types) {
      const kb = input.requests.find((item) => item.name === profile.name)?.responseKb ?? 0
      variantShares(profile.variants, none, hitRatio).forEach((part, i) => {
        const perSecond = rate * share * part
        if (perSecond <= 0) return
        const variant = profile.variants[i]!
        const entry = variant.root.stages[0]?.[0]
        if (entry && variant.ok) of(entry.component).toUsersKbPerS += perSecond * kb

        // What waits on a queue is done in the end, so a month pays for it too.
        const walk = (visit: Visit) => {
          const item = of(visit.component)
          if (visit.side === 'write') item.writesPerS += perSecond
          else item.readsPerS += perSecond
          const steps = stepsOf(visit)
          if (steps) item.stepsPerS = (item.stepsPerS ?? 0) + perSecond * steps
          if (input.countsTokens && visit.tokens !== undefined) {
            chatted.add(visit.component)
            item.tokensPerS = (item.tokensPerS ?? 0) + perSecond * visit.tokens
            item.countedPerS = (item.countedPerS ?? 0) + perSecond
          }
          // A copy sent to your own server is paid for. Queues and functions
          // take theirs free.
          if (visit.push) {
            const servers = visit.stages.flat().filter((to) => models[to.component]?.kind === 'pool')
            item.writesPerS += perSecond * servers.length
          }
          if (models[visit.component]?.kind === 'function' && !visit.rejected) {
            item.running = (item.running ?? 0) + (perSecond * nominalMs(visit)) / 1000
          }
          // Files are sent whole. Other calls carry little.
          const file = billing.files.includes(visit.component)
          item.throughKbPerS += perSecond * kb
          if (visit.via) {
            of(visit.via).throughKbPerS += perSecond * (file ? kb : billing.natKbPerCall)
          }
          visit.stages.forEach((stage) => stage.forEach(walk))
        }
        variant.root.stages.forEach((stage) => stage.forEach(walk))
      })
    }

    // Servers that run DSA components hold each request longer, so a month
    // needs more of them.
    for (const [id, item] of usage) {
      const model = models[id]
      if (model?.kind !== 'pool' || !item.stepsPerS) continue
      item.heldS = heldMs(model, stepsMs(item.stepsPerS / item.readsPerS)) / 1000
    }

    const cost = monthlyCost(
      input.nodes.flatMap(({ id, name }) => {
        const charges = billing.charges[id]
        return charges?.length ? [{ component: id, name, charges, usage: of(id) }] : []
      }),
    )
    const tokens = [...chatted].map((component) => ({
      component,
      perRequest: of(component).tokensPerS! / rate,
    }))
    return { cost, tokens }
  }

  /** Hit ratios once every store has had time to fill. */
  function steadyHits(rate: number) {
    let result = new Map<string, number>()
    states = new Map()
    for (let pass = 0; pass < 3; pass++) result = hitsFor(rate, new Map(), result)
    return result
  }

  const summaries: Record<string, TypeSummary> = {}
  const slow: Slow[] = []
  for (const { profile, share, histogram, offered, errors, spent } of types) {
    const request = input.requests.find((item) => item.name === profile.name)
    if (!request || share === 0) continue
    const latency = histogram.latency()
    const errorRate = offered > 0 ? errors / offered : 0
    const fast = latency.p99Ms !== null && latency.p99Ms <= request.p99Ms
    summaries[profile.name] = {
      label: request.label,
      ...latency,
      errorRate,
      targetP99Ms: request.p99Ms,
      meets: fast && errorRate < input.maxErrorRate,
    }
    const slowest = [...spent].sort((a, b) => b[1] - a[1])[0]
    if (!fast && latency.p99Ms !== null && slowest) {
      slow.push({ label: request.label, component: slowest[0] })
    }
  }

  const offered = sum(types.map((type) => type.offered))
  const bill = input.billing ? billFor(input.billing) : null

  const queueSummaries = [...history].map(([id, seen]) => ({
    component: inboxes.get(id)!.component,
    ...(inboxes.get(id)!.reader && { reader: inboxes.get(id)!.reader }),
    peakBacklog: Math.round(seen.peak),
    left: Math.round(seen.left),
    oldestS: seen.oldestS,
  }))
  for (const [id, seen] of history) {
    if (!seen.left) continue
    conditions.events.push({
      second: end - 1,
      text: `At the end ${count(seen.left)} messages were still waiting in ${inboxName(id)}, the oldest for ${second - 1 - seen.oldest} s.`,
    })
  }
  const behind = [...history].sort((a, b) => b[1].oldestS - a[1].oldestS)[0]
  const backlogOf = (id: string, seen: { arrivals: number; capacity: number; oldestS: number }) => {
    const { component, reader, sameKey } = inboxes.get(id)!
    const { arrivals, capacity, oldestS } = seen
    const stream = reader ? { reader, sameKey } : undefined
    return { component, arrivals, capacity, oldestS, ...(stream && { stream }) }
  }

  const work = workDone()

  return {
    ticks,
    summary: {
      ...total.latency(),
      meanMs: total.mean(),
      errorRate: offered > 0 ? sum(types.map((type) => type.errors)) / offered : 0,
      throughput: sum(ticks.map((tick) => tick.throughput)) / ticks.length,
      types: summaries,
      nodes: summariseNodes(Object.keys(models), ticks),
    },
    events: conditions.events.sort((a, b) => a.second - b.second),
    cost: bill?.cost ?? null,
    ...(work.length > 0 && { work }),
    ...(bill && bill.tokens.length > 0 && { tokens: bill.tokens }),
    availability: input.promises
      ? Object.fromEntries(
          profiles.map((profile) => [
            profile.name,
            availability(profile, input.promises!, busiest.hits),
          ]),
        )
      : {},
    hitRatios: [...groups.values()].map(({ id, holder, inMemory, key, items }) => ({
      holder,
      inMemory,
      key,
      items,
      ratio: busiest.hits.get(id) ?? 0,
      ...(input.policies?.efficiency[id] !== undefined && { own: true }),
    })),
    bottleneck: findBottleneck(
      [...peaks.values()],
      slow,
      models,
      name,
      refusal,
      behind && behind[1].oldestS >= PILING_S ? backlogOf(...behind) : undefined,
    ),
    queues: queueSummaries,
    errors: [
      ...new Map(
        [...profiles.map(({ error }) => error), ...(input.policies?.errors ?? [])].flatMap(
          (error) =>
            error ? [[`${error.component}|${error.line}|${error.message}`, error] as const] : [],
        ),
      ).values(),
    ],
  }
}
