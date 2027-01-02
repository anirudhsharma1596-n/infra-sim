// What the coach tells the learner is wrong. Everything here comes from the
// design and from what the tests and the load test showed. No model is asked:
// a model only explains what is found here.
import type { ComponentType } from '../catalog/types.ts'
import { paymentTotals } from './load/soFar.ts'
import type { LoadResult, NodeModel } from './load/types.ts'
import { errorText } from './logic/judge.ts'
import type { Call, RequestRun } from './logic/types.ts'
import type { ProjectEdge } from './project.ts'

export interface Finding {
  /** A problem is something that fails now. A risk could be better. */
  level: 'problem' | 'risk'
  title: string
  /** The facts behind it. */
  detail: string
  /** Which way to go, for a hint. */
  lead?: string
  /** The components it is about. */
  nodes: string[]
}

export interface CoachInput {
  nodes: { id: string; type: ComponentType }[]
  edges: ProjectEdge[]
  /** How each component copes with load, where it has settings. */
  models: Record<string, NodeModel | null | undefined>
  /** Settings that are allowed but risky. */
  warnings: { node: string; text: string }[]
  /** Null when the tests haven't run since the design changed. */
  tests: { name: string; passed: boolean; reason: string | null; run: RequestRun }[] | null
  /** Null when the load test hasn't. */
  load: LoadResult | null
  maxErrorRate: number
}

/** Busy enough that a little more traffic would have to wait. */
const NEARLY_FULL = 0.8
/** A message waiting this long is piling up, as in the load test's own words. */
const PILING_S = 5
const RARELY = 0.5

const list = (names: string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)!}`

const percent = (share: number) => `${Math.round(share * 1000) / 10}%`
const count = (value: number) => Math.round(value).toLocaleString('en-US')
const seconds = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`)

/** Components that are not called, so not being reached says nothing. */
const uncalled: ComponentType[] = ['users', 'virtual-network']

/** What adds room, by kind of component. */
const roomFor: Partial<Record<ComponentType, string>> = {
  notifications: 'Publish less often, or ask AWS to raise the quota.',
  'app-server': 'More instances, a bigger instance type or Auto Scaling add room.',
  cache: 'A bigger node type adds room.',
  database: 'Raise its read or write capacity, or call it less, for example with a cache.',
  postgres: 'A bigger instance, read replicas or a cache in front add room.',
  mongodb: 'Bigger servers, more shards or a cache in front add room.',
  cassandra: 'More nodes, bigger servers or a cache in front add room.',
  'ai-model': 'Raise its rate limit, or call it less.',
  'embedding-model': 'Raise its rate limit, or call it less.',
  'vector-db': 'A bigger instance or read replicas add room.',
  agent: 'Raise its concurrency, or make each run shorter.',
  'agent-loop': 'Raise its concurrency, or make its steps shorter.',
  tool: 'Raise its concurrency, or make each run shorter.',
  stream: 'More or bigger brokers add room.',
  websocket: 'Send less, for example to fewer people, or ask AWS for a bigger quota.',
  payment: 'It is another company’s: send it less, for example by trying again less often.',
}

/** A rate limiter is full on purpose: what it turns away is said on its own. */
const limits = (item: { type: ComponentType }) => item.type === 'rate-limiter'

/** How many zones a component can lose one of and carry on in. */
function zonesUsed(model: NodeModel): number | null {
  if (model.kind === 'pool') {
    const { fleet, replicas, instances } = model
    if (fleet) return Math.min(fleet.zones, instances)
    if (replicas) return Math.min(replicas.zones, replicas.replicas + 1)
    return null
  }
  if (model.kind !== 'cluster') return null
  const { topology } = model
  if (topology.engine === 'postgres') return topology.standby ? 2 : 1
  return Math.min(topology.zones, topology.copies)
}

function reachedBy(input: CoachInput): Set<string> {
  const reached = new Set<string>()
  const walk = (call: Call) => {
    reached.add(call.component)
    call.calls.forEach(walk)
  }
  for (const { run } of input.tests ?? []) {
    for (const each of [run, ...(run.others ?? [])]) walk(each.trace)
  }
  for (const [id, seen] of Object.entries(input.load?.summary.nodes ?? {})) {
    if (seen.peakArrivals > 0) reached.add(id)
  }
  return reached
}

function testsFailed({ tests }: CoachInput): Finding[] {
  return (tests ?? []).flatMap((test, i) =>
    test.passed
      ? []
      : [
          {
            level: 'problem' as const,
            title: `Test ${i + 1} fails: ${test.name}`,
            detail: test.reason ?? 'It didn’t pass.',
            nodes: [],
          },
        ],
  )
}

function notReached(input: CoachInput): Finding[] {
  const called = input.nodes.filter((node) => !uncalled.includes(node.type))
  const callersOf = (id: string) =>
    input.edges.filter((edge) => edge.to === id).map((edge) => edge.from)

  const unconnected: Finding[] = called
    .filter((node) => callersOf(node.id).length === 0)
    .map(({ id }) => ({
      level: 'problem',
      title: `Nothing calls ${id}`,
      detail: `${id} has no arrow pointing to it, so no request can reach it.`,
      lead: 'Draw an arrow to it from the component that should call it, or remove it.',
      nodes: [id],
    }))

  // Without a run there is no telling what the code calls.
  if (!input.tests) return unconnected
  const reached = reachedBy(input)
  const missed: Finding[] = called.flatMap(({ id }) => {
    // Only the first one missed along a path: the rest follow from it.
    const from = callersOf(id).find((caller) => caller === 'users' || reached.has(caller))
    if (reached.has(id) || !from) return []
    return [
      {
        level: 'problem' as const,
        title: `No request reaches ${id}`,
        detail: `${from} has an arrow to it, but no request in your tests got there.`,
        lead: `${from} has to call it, with send('${id}', …) if it runs your code.`,
        nodes: [id, from],
      },
    ]
  })
  return [...unconnected, ...missed]
}

interface Busy {
  id: string
  type: ComponentType
  peak: number
  rejected: number
}

function busiest({ nodes, load }: CoachInput): Busy[] {
  return nodes.flatMap(({ id, type }) => {
    const seen = load?.summary.nodes[id]
    return seen ? [{ id, type, peak: seen.peakUtilisation, rejected: seen.rejected }] : []
  })
}

/**
 * A payment company that fails some calls isn't overloaded for it, and a circuit
 * breaker refuses calls because something behind it is failing.
 */
const overloadedNow = ({ type, peak, rejected }: Busy) =>
  peak > 1 || (type !== 'payment' && type !== 'circuit-breaker' && rejected >= 1)

function overloaded(input: CoachInput): Finding[] {
  const refusing = busiest(input)
    .filter((item) => limits(item) && item.rejected >= 1)
    .map(({ id, rejected }): Finding => ({
      level: 'problem',
      title: `${id} turned requests away`,
      detail: `More asked than its limit allows: over the run it turned ${count(rejected)} requests away.`,
      lead: 'Raise its limit if what is behind it can take more, or give that more room first.',
      nodes: [id],
    }))
  const full = busiest(input)
    .filter((item) => !limits(item) && overloadedNow(item))
    .map(({ id, type, peak, rejected }): Finding => ({
      level: 'problem',
      title: `${id} is overloaded`,
      detail: `At its busiest it was asked for ${count(peak * 100)}% of what it can do${
        rejected >= 1 ? `, and over the run it turned ${count(rejected)} requests away` : ''
      }.`,
      lead: roomFor[type] ?? 'Give it more room, or send it less.',
      nodes: [id],
    }))
  return [...refusing, ...full]
}

function nearlyFull(input: CoachInput): Finding[] {
  return busiest(input)
    .filter((item) => !limits(item) && !overloadedNow(item) && item.peak >= NEARLY_FULL)
    .map(({ id, type, peak }) => ({
      level: 'risk',
      title: `${id} is nearly full`,
      detail: `It was ${count(peak * 100)}% busy at its busiest, so a little more traffic would have to wait.`,
      lead: roomFor[type] ?? 'Give it more room, or send it less.',
      nodes: [id],
    }))
}

function missedTargets({ load, maxErrorRate }: CoachInput): Finding[] {
  return Object.values(load?.summary.types ?? {})
    .filter((type) => !type.meets)
    .map((type) => {
      const slow = type.p99Ms !== null && type.p99Ms > type.targetP99Ms
      const facts = [
        slow && `p99 is ${seconds(type.p99Ms!)}, and should be under ${seconds(type.targetP99Ms)}.`,
        type.errorRate > maxErrorRate &&
          `${percent(type.errorRate)} of requests fail, and under ${percent(maxErrorRate)} may.`,
        load!.bottleneck.component && load!.bottleneck.text,
      ]
      return {
        level: 'problem',
        title: `${type.label} misses its target`,
        detail: facts.filter(Boolean).join(' '),
        nodes: load!.bottleneck.component ? [load!.bottleneck.component] : [],
      }
    })
}

function piledUp({ load }: CoachInput): Finding[] {
  return (load?.queues ?? [])
    .filter((queue) => queue.oldestS >= PILING_S)
    .map(({ component, reader, peakBacklog, oldestS }) => ({
      level: 'problem',
      title: reader ? `${reader} falls behind on ${component}` : `Messages pile up in ${component}`,
      detail: `Up to ${count(peakBacklog)} were waiting, the longest for ${count(oldestS)} s.`,
      lead: reader
        ? 'Add partitions, give events keys that differ, or make each one quicker.'
        : 'Handle more messages at once, or make each one quicker.',
      nodes: reader ? [component, reader] : [component],
    }))
}

function chargedTwice({ load, nodes }: CoachInput): Finding[] {
  const money = load && paymentTotals(load.ticks)
  if (!money || Math.round(money.twice) === 0) return []
  return [
    {
      level: 'problem',
      title: 'Customers are charged twice',
      detail: `In the load test ${count(money.twice)} of the ${count(money.charged)} customers charged paid more than once.`,
      lead: 'Send the payment provider a key that stays the same each time you try again for one order.',
      nodes: nodes.filter((node) => node.type === 'payment').map((node) => node.id),
    },
  ]
}

function codeMistakes(input: CoachInput): Finding[] {
  // A failed test already says what is wrong with the code.
  if (testsFailed(input).length > 0) return []
  return (input.load?.errors ?? []).map((error) => ({
    level: 'problem',
    title: 'The load test hit a code mistake',
    detail: errorText(error),
    nodes: [error.component],
  }))
}

/** The setting that spreads a component over zones. */
function spread(id: string, model: NodeModel): string {
  if (model.kind === 'cluster') {
    return model.topology.engine === 'postgres'
      ? `turn on ${id}’s standby`
      : `set ${id}’s Availability zones to 2 or more, with 2 copies or more`
  }
  const needs = model.kind === 'pool' && model.replicas ? 'a replica' : '2 instances or more'
  return `set ${id}’s Availability zones to 2 or more, with ${needs}`
}

function oneZone({ nodes, models }: CoachInput): Finding[] {
  const found = nodes.flatMap(({ id }) => {
    const model = models[id]
    return model && zonesUsed(model) === 1 ? [{ id, how: spread(id, model) }] : []
  })
  const ids = found.map((item) => item.id)
  if (ids.length === 0) return []
  const one = ids.length === 1
  return [
    {
      level: 'risk',
      title: `${list(ids)} ${one ? 'runs' : 'run'} in one availability zone`,
      detail: `If that zone fails, ${one ? 'it stops' : 'they all stop'}.`,
      lead: `It is a setting, not a new component: ${list(found.map((item) => item.how))}.`,
      nodes: ids,
    },
  ]
}

function rarelyHits({ load }: CoachInput): Finding[] {
  return (load?.hitRatios ?? [])
    .filter((hit) => hit.ratio < RARELY)
    .map(({ holder, inMemory, key, ratio }) => ({
      level: 'risk',
      title: `${holder}${inMemory ? ' memory' : ''} rarely helps`,
      detail: `Only ${percent(ratio)} of lookups of ${key}, and keys like it, are found there.`,
      lead: 'Keep things longer, make it bigger, or keep something that is asked for more often.',
      nodes: [holder],
    }))
}

function riskySettings({ warnings }: CoachInput): Finding[] {
  return warnings.map(({ node, text }) => ({
    level: 'risk',
    title: `${node} has a risky setting`,
    detail: text,
    nodes: [node],
  }))
}

/** Problems first, then what could be better. */
export function findIssues(input: CoachInput): Finding[] {
  return [
    testsFailed,
    chargedTwice,
    codeMistakes,
    notReached,
    overloaded,
    missedTargets,
    piledUp,
    nearlyFull,
    oneZone,
    rarelyHits,
    riskySettings,
  ].flatMap((check) => check(input))
}
