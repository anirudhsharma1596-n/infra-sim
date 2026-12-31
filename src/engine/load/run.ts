// The load run. Each simulated second it works out what is working, how much
// reaches each component, what queues or is turned away, and samples 1,000
// journeys for latency. All randomness comes from the seed.
import { availability } from '../cost/availability.ts'
import { monthlyCost, type CostReport, type Usage } from '../cost/cost.ts'
import type { Project } from '../project.ts'
import { createRng } from '../rng.ts'
import { findBottleneck, type Peak, type Slow } from './bottleneck.ts'
import { createConditions, type Lane, type State } from './conditions.ts'
import { hitRatios, type KeyTraffic } from './hitRatio.ts'
import { Histogram } from './histogram.ts'
import { stepQueue, waiting } from './queue.ts'
import type {
  KeyGroup,
  LoadInput,
  LoadResult,
  NodeModel,
  NodeTick,
  Side,
  Tick,
  TypeSummary,
  Variant,
  Visit,
} from './types.ts'

const JOURNEYS = 1000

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

const keyOf = (component: string, side: Side) => `${component}|${side}`

const sidesOf = (model: NodeModel): Side[] =>
  model.kind === 'limit' ? ['read', 'write'] : ['read']

const laneCapacity = (lane: Lane) => lane.servers / (lane.serviceMs / 1000)

function countVisits(root: Visit): Map<string, number> {
  const counts = new Map<string, number>()
  const count = (key: string) => counts.set(key, (counts.get(key) ?? 0) + 1)
  const walk = (visit: Visit) => {
    if (visit.via) count(keyOf(visit.via, 'read'))
    // A call the NAT gateway dropped never reaches the other side.
    if (!visit.blocked) count(keyOf(visit.component, visit.side))
    visit.stages.forEach((stage) => stage.forEach(walk))
  }
  // Users itself is the source, not a visit.
  root.stages.forEach((stage) => stage.forEach(walk))
  return counts
}

/** The share of each variant, given what gets turned away and what hits. */
function shares(
  variants: Variant[],
  rejects: Map<string, number>,
  hits: Map<string, number>,
): number[] {
  const result = variants.map((variant) => {
    let share = 1
    for (const decision of variant.decisions) {
      if (decision.kind === 'call') {
        const rejected = rejects.get(keyOf(decision.component, decision.side)) ?? 0
        share *= decision.ok ? 1 - rejected : rejected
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

  const mixTotal = profiles.reduce((sum, item) => sum + (traffic.mix[item.name] ?? 0), 0)
  const types = profiles.map((profile) => ({
    profile,
    share: mixTotal ? (traffic.mix[profile.name] ?? 0) / mixTotal : 0,
    visits: profile.variants.map((variant) => countVisits(variant.root)),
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

  /** Hit ratios for the lookups that reach each cache at these rates. */
  function hitsFor(
    rate: number,
    rejects: Map<string, number>,
    hits: Map<string, number>,
    second?: number,
  ) {
    const lookups = new Map<string, number>()
    for (const { profile, share } of types) {
      shares(profile.variants, rejects, hits).forEach((part, i) => {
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
        keys: group.items ? audience[group.items] : 1,
        skew: audience.skew,
        ttlSeconds: longest(group, model),
        warmSeconds: second === undefined ? undefined : conditions.emptiedFor(group.holder, second),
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

  let states = new Map<string, State>()
  let second = 0
  let backlog = new Map<string, number>()
  let rejects = new Map<string, number>()
  let hits = new Map<string, number>()
  const peaks = new Map<string, Peak>()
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
    for (const { profile, share, visits } of types) {
      shares(profile.variants, rejects, hits).forEach((part, i) => {
        for (const [key, times] of visits[i]!) {
          arrivals.set(key, (arrivals.get(key) ?? 0) + rate * share * part * times)
        }
      })
    }
    return arrivals
  }

  /** What one component turns away this second, and what is left waiting. */
  function queueFor(id: string, model: NodeModel, side: Side, asked: number) {
    const state = states.get(id)!
    const key = keyOf(id, side)

    if (model.kind === 'limit') {
      const capacity = side === 'write' ? model.writeRps : model.readRps
      const rejected = state.lost ? asked : stepQueue(0, asked, capacity, 0).rejected
      const share = asked > 0 ? Math.min(1, rejected / asked) : state.lost
      return { rejected, share, capacity, reaching: state.lost ? 0 : asked, lanes: [] }
    }

    // A provider's rate limit turns requests away before they reach a server.
    const limited = Math.max(0, asked - (model.maxRps ?? Infinity))
    const live = (asked - limited) * (1 - state.lost)
    const lanes = state.lanes.map((lane) => {
      const name = `${key}|${lane.key}`
      const arrivals = live * lane.share
      const capacity = laneCapacity(lane)
      const step = stepQueue(backlog.get(name) ?? 0, arrivals, capacity, lane.queueMax)
      const share = arrivals > 0 ? Math.min(1, step.rejected / arrivals) : 0
      return { lane, name, arrivals, capacity, ...step, share }
    })
    const rejected =
      limited + (asked - limited) * state.lost + lanes.reduce((sum, lane) => sum + lane.rejected, 0)
    const share = asked > 0 ? Math.min(1, rejected / asked) : state.lost
    const total = lanes.reduce((sum, lane) => sum + lane.capacity, 0)
    return {
      rejected,
      share,
      capacity: Math.min(total, model.maxRps ?? Infinity),
      // What goes to a server that is gone is no load on the others.
      reaching: asked * (1 - state.lost),
      lanes,
    }
  }

  /** The share each component would turn away. Leaves the queues as they are. */
  function turnedAway(arrivals: Map<string, number>) {
    const result = new Map<string, number>()
    for (const [id, model] of Object.entries(models)) {
      for (const side of sidesOf(model)) {
        const key = keyOf(id, side)
        result.set(key, queueFor(id, model, side, arrivals.get(key) ?? 0).share)
      }
    }
    if (input.network) {
      result.set(keyOf(input.network.id, 'read'), conditions.natDown(second) ? 1 : 0)
    }
    return result
  }

  /**
   * What one component turns away never reaches the next, and a fallback can add
   * load somewhere else. So try the second until the answer stops moving,
   * starting from the last second's.
   */
  function settledArrivals(rate: number) {
    let arrivals = arrivalsFor(rate)
    for (let round = 0; round < 8; round++) {
      const next = turnedAway(arrivals)
      const moved = [...next].some(
        ([key, share]) => Math.abs(share - (rejects.get(key) ?? 0)) > 1e-3,
      )
      rejects = next
      if (!moved) break
      arrivals = arrivalsFor(rate)
    }
    return arrivals
  }

  const duration = Math.max(1, Math.floor(traffic.durationS))
  let lastArrivals = new Map<string, number>()
  for (second = 0; second < duration; second++) {
    const rate = rateAt(traffic, second)
    states = conditions.at(second, (id) => lastArrivals.get(keyOf(id, 'read')) ?? 0)
    const arrivals = settledArrivals(rate)
    lastArrivals = arrivals

    // Queues.
    rejects = new Map()
    const waits = new Map<string, Wait>()
    /** Share each queue turns away, for choosing where a journey goes. */
    const full = new Map<string, number>()
    const nextBacklog = new Map<string, number>()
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
      for (const side of sidesOf(model)) {
        const key = keyOf(id, side)
        const asked = arrivals.get(key) ?? 0
        const step = queueFor(id, model, side, asked)
        const { share, capacity, reaching } = step
        rejects.set(key, share)
        node.arrivals += asked
        node.rejected += step.rejected

        // The busiest queue speaks for the component.
        let busiest: { arrivals: number; capacity: number; isSlow?: boolean } = {
          arrivals: reaching,
          capacity,
        }
        for (const { lane, name, arrivals: sent, capacity: room, ...queued } of step.lanes) {
          nextBacklog.set(name, queued.backlog)
          full.set(name, queued.share)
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
    if (input.network) {
      const key = keyOf(input.network.id, 'read')
      rejects.set(key, conditions.natDown(second) ? 1 : 0)
    }

    // Journeys, using this second's rejections.
    const tickLatency = new Histogram()
    let answered = 0
    let failed = 0
    for (const type of types) {
      const { profile, share } = type
      const offered = rate * share
      if (share === 0) continue
      const part = shares(profile.variants, rejects, hits)
      const good = part.map((value, i) => (profile.variants[i]!.ok ? value : 0))
      const okShare = good.reduce((sum, value) => sum + value, 0)

      let errorRate = 1
      if (okShare > 0) {
        const journeys = Math.max(1, Math.round(JOURNEYS * share))
        const weight = (offered * okShare) / journeys
        let late = 0
        for (let i = 0; i < journeys; i++) {
          let pick = rng() * okShare
          let index = 0
          while (index < good.length - 1 && (pick -= good[index]!) >= 0) index++
          const ms = journey(profile.variants[index]!.root, { waits, full }, type.spent)
          if (ms > timeoutMs) {
            late++
            continue
          }
          tickLatency.add(ms, weight)
          type.histogram.add(ms, weight)
          total.add(ms, weight)
        }
        errorRate = Math.max(0, 1 - okShare) + okShare * (late / journeys)
      }
      type.offered += offered
      type.errors += offered * errorRate
      answered += offered * (1 - errorRate)
      failed += offered * errorRate
    }

    ticks.push({
      second,
      offered: rate,
      throughput: answered,
      errorRate: answered + failed > 0 ? failed / (answered + failed) : 0,
      ...tickLatency.latency(),
      nodes,
    })
    if (rate >= busiest.rate) busiest = { rate, hits }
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

  /** The time one sampled request takes. */
  function journey(
    visit: Visit,
    queues: { waits: Map<string, Wait>; full: Map<string, number> },
    spent: Map<string, number>,
  ): number {
    if (visit.rejected) return 0
    let ms = 0
    const model = models[visit.component]
    const state = states.get(visit.component)
    if (model && state) {
      const key = keyOf(visit.component, visit.side)
      const lane = laneFor(state.lanes, key, queues.full)
      ms = lane?.serviceMs ?? state.serviceMs
      if (lane?.mixed) {
        const { slowShare, slowMs, usualMs } = lane.mixed
        ms = rng() < slowShare ? slowMs : usualMs
      }
      if (model.spread > 0) {
        const normal = Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng())
        // Log-normal, keeping the mean.
        ms *= Math.exp(model.spread * normal - model.spread ** 2 / 2)
      }
      const wait = lane && queues.waits.get(`${key}|${lane.key}`)
      if (wait) {
        ms += wait.backlogMs
        if (rng() < wait.chance) ms += -Math.log(1 - rng()) * wait.waitMs
      }
      spent.set(visit.component, (spent.get(visit.component) ?? 0) + ms)
    }
    let below = 0
    for (const stage of visit.stages) {
      let longest = 0
      for (const child of stage) {
        const hop = hopMs + crossing(visit.component, child.component)
        longest = Math.max(longest, 2 * hop + journey(child, queues, spent))
      }
      below += longest
    }
    // A gateway that gives up loses the request, however long it then takes.
    if (model?.kind === 'pool' && model.timeoutMs !== undefined && below > model.timeoutMs) {
      return Infinity
    }
    return ms + below
  }

  /** Extra delay, on average, when a call can cross zones. */
  function crossing(from: string, to: string): number {
    const zones = input.zones
    if (!zones || !(from in zones) || !(to in zones)) return 0
    const spread = Math.max(zones[from]!, zones[to]!)
    return (input.crossZoneMs ?? 0) * (1 - 1 / spread)
  }

  /** What a month at the average rate costs, with every part working. */
  function billFor(billing: NonNullable<LoadInput['billing']>): CostReport {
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
    for (const { profile, share } of types) {
      const kb = input.requests.find((item) => item.name === profile.name)?.responseKb ?? 0
      shares(profile.variants, none, hitRatio).forEach((part, i) => {
        const perSecond = rate * share * part
        if (perSecond <= 0) return
        const variant = profile.variants[i]!
        const entry = variant.root.stages[0]?.[0]
        if (entry && variant.ok) of(entry.component).toUsersKbPerS += perSecond * kb

        const walk = (visit: Visit) => {
          const item = of(visit.component)
          if (visit.side === 'write') item.writesPerS += perSecond
          else item.readsPerS += perSecond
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

    return monthlyCost(
      input.nodes.flatMap(({ id, name }) => {
        const charges = billing.charges[id]
        return charges?.length ? [{ component: id, name, charges, usage: of(id) }] : []
      }),
    )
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

  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)
  const offered = sum(types.map((type) => type.offered))

  return {
    ticks,
    summary: {
      ...total.latency(),
      meanMs: total.mean(),
      errorRate: offered > 0 ? sum(types.map((type) => type.errors)) / offered : 0,
      throughput: sum(ticks.map((tick) => tick.throughput)) / ticks.length,
      types: summaries,
      nodes: Object.fromEntries(
        Object.keys(models).map((id) => {
          const seen = ticks.map((tick) => tick.nodes[id]!)
          return [
            id,
            {
              peakArrivals: Math.max(...seen.map((node) => node.arrivals)),
              peakUtilisation: Math.max(...seen.map((node) => node.utilisation)),
              peakQueue: Math.max(...seen.map((node) => node.queue)),
              rejected: sum(seen.map((node) => node.rejected)),
            },
          ]
        }),
      ),
    },
    events: conditions.events.sort((a, b) => a.second - b.second),
    cost: input.billing ? billFor(input.billing) : null,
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
    })),
    bottleneck: findBottleneck([...peaks.values()], slow, models, name),
    errors: [
      ...new Map(
        profiles.flatMap(({ error }) =>
          error ? [[`${error.component}|${error.line}|${error.message}`, error] as const] : [],
        ),
      ).values(),
    ],
  }
}
