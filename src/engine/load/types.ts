// The load run works in two steps. A profile (in the sandbox, because it runs the
// learner's code) finds every path a request can take. The load engine then
// pushes traffic along those paths.
import type { ComponentType } from '../../catalog/types.ts'
import type { DsaDesign } from '../../dsa/engine/types.ts'
import type { CodeError, LogicRequest, ScenarioData } from '../logic/types.ts'
import type { Charge, CostReport } from '../cost/cost.ts'
import type { NetworkRules } from '../network.ts'
import type { BreakerRule, Phase } from './breaker.ts'
import type { LimiterRule } from './limiter.ts'
import type { Failure, Project, ProjectEdge } from '../project.ts'

/** Databases count reads and writes apart. Everything else only uses 'read'. */
export type Side = 'read' | 'write'

/** What there are many of, so that each has its own key. */
export type Items = 'videos' | 'users' | 'items'

/** One call to a DSA component, and what it takes. */
export interface Work {
  /** The DSA component's box. */
  component: string
  /** How many made-up values it was measured on. */
  items: number
  steps: number
  /** More steps than could be counted. */
  over?: boolean
}

/** One visit on a path. Calls in one stage run at the same time. */
export interface Visit {
  component: string
  side: Side
  /** Turned away, so it does no work and calls nothing. */
  rejected: boolean
  stages: Visit[][]
  /** On a database or stream call, the key, when every request uses the same one. */
  key?: string
  /** The virtual network, when the call goes out through its NAT gateway. */
  via?: string
  /** The NAT gateway was down, so the call never got there. */
  blocked?: boolean
  /** A queue or a stream: what is below it happens after the user has their answer. */
  later?: boolean
  /** Handed on by a notification: done at once, but nobody waits for it. */
  push?: boolean
  /** About how many tokens a chat sent to a model. */
  tokens?: number
  /** A consumer that didn't manage a message, which therefore stays queued. */
  failed?: boolean
  /** A payment provider: money was taken on this call. */
  took?: boolean
  /** Money had already been taken for that order. */
  again?: boolean
  /** The charge carried a key, so trying again takes nothing more. */
  keyed?: boolean
  /** Answered with a failure, which is what a circuit breaker counts. */
  error?: boolean
  /** A second try, or something a second try led to. */
  repeat?: boolean
  /** Done after the user had their answer, once a person had been asked. */
  after?: boolean
  /** A function stopped at its time limit, which whoever called it was told. */
  timedOut?: boolean
  /** The DSA components it runs while it is here, one entry for each call. */
  work?: Work[]
}

/** Something that can go either way, and so splits a request's path. */
export type Decision =
  | { kind: 'call'; component: string; side: Side; ok: boolean; key?: string }
  | { kind: 'lookup'; group: string; hit: boolean }
  /**
   * A payment provider declining a card or losing its answer, or a call failing
   * because its box is set to, `often` of the time.
   */
  | {
      kind: 'chance'
      component: string
      what: 'declined' | 'lost' | 'fails'
      often?: number
      happened: boolean
    }

export interface Variant {
  decisions: Decision[]
  root: Visit
  /** Answered with a 2xx or a redirect. */
  ok: boolean
}

/** The keys that one place in the code looks up. */
export interface KeyGroup {
  id: string
  /** The component holding them. */
  holder: string
  /** In each instance's own memory, not in a Cache. */
  inMemory: boolean
  /** The key asked for by the first sample. */
  key: string
  /** Null when every request asks for the same key. */
  items: Items | null
  ttlSeconds: number | null
  /** Something writes the key, so a lookup can find it. */
  filled: boolean
}

export interface RequestProfile {
  name: string
  variants: Variant[]
  groups: KeyGroup[]
  error: CodeError | null
}

export interface LoadRequest {
  name: string
  entry: LogicRequest['entry']
  to?: string
  /** Two examples that differ only in which video or user they are for. */
  samples: [LogicRequest['request'], LogicRequest['request']]
  varies: Items
  /** Which turn of a conversation is measured. The first when left out. */
  turns?: number
  /** What is sent before each sample, such as the connects it needs. */
  before?: [LogicRequest['request'][], LogicRequest['request'][]]
}

/** What the scenario says about its traffic. */
export interface ScenarioLoad {
  requests: (LoadRequest & { label: string; p99Ms: number; responseKb: number })[]
  /** How many videos and users there are. Made up, so shown to the learner. */
  audience: Record<Exclude<Items, 'items'>, number> & { items?: number; skew: number }
  maxErrorRate: number
  /** Where work done after the answer is a target too: how long a message may wait. */
  maxQueueWaitS?: number
  /** Charging a customer twice misses the target, however quick the answers. */
  chargesOnce?: boolean
  /** Cost tokens by what the code sends a model, not by the model's setting. */
  countsTokens?: boolean
  /** How long a user waits before giving up, if not the usual time. */
  giveUpMs?: number
  /** Extra items the profile's second samples need. */
  data: Pick<ScenarioData, 'database' | 'storage'>
}

/** Everything a profile needs, as plain data that can be sent to the sandbox. */
export interface ProfileJob {
  kind: 'profile'
  /** JavaScript when left out. */
  language?: 'python'
  seed: number
  design: {
    nodes: { id: string; type: ComponentType; code: string; algorithm?: DsaDesign }[]
    edges: ProjectEdge[]
    network?: NetworkRules
  }
  requests: LoadRequest[]
  data: ScenarioData
  /** How many values to measure each DSA component with, by its id. */
  measure?: Record<string, number>
  /** Set when a Cache runs the learner's eviction code, which is then tried. */
  policies?: {
    caches: { id: string; code: string; capacity: number }[]
    audience: ScenarioLoad['audience']
    mix: Record<string, number>
  }
}

/** How the learner's eviction code did. */
export interface PolicyResult {
  /** For each key group, its hits as a share of least recently used's. */
  efficiency: Record<string, number>
  errors: CodeError[]
}

/** How much a component can take, and how long it needs. */
export type NodeModel =
  | {
      /** A pool of servers: requests queue when all are busy. */
      kind: 'pool'
      instances: number
      /** Requests handled at once, across all instances. */
      servers: number
      /** On each server: a DSA component's work can't go faster than these. */
      vcpus?: number
      serviceMs: number
      /** Sigma of the log-normal service time. */
      spread: number
      queueMax: number
      /** Items each instance can keep in memory. For a Cache, the items it holds. */
      memoryItems: number
      /** Requests a second the provider allows. The rest are turned away. */
      maxRps?: number
      /** A payment provider: how often it fails, declines or loses an answer. */
      failShare?: number
      declineShare?: number
      lostShare?: number
      /** Gives up when what it calls takes longer. */
      timeoutMs?: number
      /** The longest a CDN keeps an item. */
      ttlSeconds?: number
      /** App servers: which can die, be left out or be added. */
      fleet?: Fleet
      /** Caches: what happens when a node is lost. */
      replicas?: ReplicaSet
    }
  | {
      /** Your code on Lambda: no queue, and a limit on how many run at once. */
      kind: 'function'
      concurrency: number
      /** Time its own code takes. A run also lasts as long as what it waits for. */
      serviceMs: number
      spread: number
      /** A run that takes longer is stopped. */
      timeoutMs: number
    }
  | {
      /** A database on its own servers: reads and writes queue apart. */
      kind: 'cluster'
      readMs: number
      writeMs: number
      spread: number
      queueMax: number
      /** Requests one server works on at once. */
      atOnce: number
      topology: Topology
    }
  | {
      /** A queue: takes every message, and hands them over as fast as they are handled. */
      kind: 'queue'
      /** Messages its consumer works on at once. */
      concurrency: number
      /** Time to put a message on. */
      serviceMs: number
      spread: number
    }
  /**
   * A log split into partitions. Each box it points to reads all of it, one
   * event at a time in each partition.
   */
  | {
      kind: 'stream'
      partitions: number
      /** Events its brokers take in a second. The rest are turned away. */
      rps: number
      /** Time to add an event. */
      serviceMs: number
      spread: number
    }
  /** A circuit breaker, which stops calls to what keeps failing. */
  | ({ kind: 'breaker'; serviceMs: number; spread: number } & BreakerRule)
  /** A rate limiter of your own, deciding what reaches what is behind it. */
  | ({ kind: 'limiter'; serviceMs: number; spread: number } & LimiterRule)
  | {
      /** A managed rate limit: the excess is turned away at once. */
      kind: 'limit'
      serviceMs: number
      spread: number
      readRps: number
      writeRps: number
    }

/** How the servers of a database are arranged. */
export type Topology =
  | {
      /** One primary takes the writes. Read replicas share the reads. */
      engine: 'postgres'
      replicas: number
      /** A spare primary in a second zone. */
      standby: boolean
      zones: number
      /** Seconds for the standby to take over. */
      failoverS: number
      maxConnections: number
      connectionsPerServer: number
      /** The app servers that hold connections to it. */
      callers: string[]
    }
  | {
      /** Keys are split into shards, each a primary and its copies. */
      engine: 'mongodb'
      shards: number
      copies: number
      zones: number
      /** Seconds to elect a new primary. */
      electionS: number
      majorityWrites: boolean
    }
  | {
      /** Every node is alike, and each key is kept on `copies` of them. */
      engine: 'cassandra'
      nodes: number
      copies: number
      readNeeds: number
      writeNeeds: number
      zones: number
    }

export interface Fleet {
  /** Auto Scaling keeps at least `instances` and at most this many. 0 is off. */
  max: number
  zones: number
  /** Seconds a new server takes to be ready. */
  startS: number
  /** Share of capacity in use above which servers are added. */
  scaleAt: number
  /** Set when every caller goes through a load balancer, or is a queue. */
  balancer: {
    /** Behind a queue: the servers ask for work, so a stopped one gets none. */
    pull?: boolean
    /** Sends each request to the server with the fewest in progress. */
    leastOutstanding: boolean
    /** Seconds of failed health checks before a server is left out. */
    noticeS: number
    /** Seconds of passed health checks before it is used again. */
    rejoinS: number
  } | null
}

export interface ReplicaSet {
  replicas: number
  zones: number
  /** Seconds to hand over to a replica. */
  failoverS: number
  /** Seconds to put a new node in place when there is none. */
  replaceS: number
}

export interface Billing {
  /** Average requests a second over a month. */
  averageRps: number
  charges: Record<string, Charge[]>
  /** Data a call through NAT carries, unless it fetches a file. */
  natKbPerCall: number
  /** Components whose answers are whole files. */
  files: string[]
}

/** Something the learner does while a run plays. It counts from its second on. */
export type LiveChange =
  | { kind: 'traffic'; atS: number; rps: number }
  | { kind: 'add-server' | 'remove-server'; atS: number; target: string }

export interface LoadInput {
  seed: number
  /** `rps` is the peak. The average, for cost, is under `billing`. */
  traffic: Pick<Project['traffic'], 'rps' | 'mix' | 'durationS' | 'pattern'>
  nodes: { id: string; name: string }[]
  /** By component id. */
  models: Record<string, NodeModel>
  profiles: RequestProfile[]
  requests: { name: string; label: string; p99Ms: number; responseKb?: number }[]
  audience: ScenarioLoad['audience']
  maxErrorRate: number
  /** Present when a Cache runs the learner's eviction code. */
  policies?: PolicyResult
  hopMs: number
  /** The time one step of a DSA component takes a server. */
  stepMs?: number
  timeoutMs: number
  failures?: Failure[]
  changes?: LiveChange[]
  countsTokens?: boolean
  /** Stop after this many seconds. Traffic patterns still go by `durationS`. */
  untilS?: number
  /** The virtual network's NAT gateways. */
  network?: { id: string; nat: NetworkRules['nat']; zones: number }
  /** How many zones each component inside the network is spread over. */
  zones?: Record<string, number>
  /** Extra delay on a call that crosses zones. */
  crossZoneMs?: number
  /** Leave out to skip monthly cost. */
  billing?: Billing
  /** The share of time each component's provider promises it is up. */
  promises?: Record<string, number>
}

export interface Event {
  second: number
  text: string
}

export interface Latency {
  p50Ms: number | null
  p95Ms: number | null
  p99Ms: number | null
}

export interface NodeTick {
  /** Requests a second arriving. */
  arrivals: number
  /** Demand over capacity, so it can pass 1. For a database, the busier side. */
  utilisation: number
  /** Requests waiting. */
  queue: number
  /** Requests a second turned away. */
  rejected: number
  /** App servers that are running, out of those there are. */
  up?: number
  of?: number
  /** Nothing here can answer. */
  down?: boolean
  /** For a queue: how long the oldest message has waited, in seconds. */
  oldestS?: number
  /** A rate limiter: being over 100% means it is holding requests back. */
  limit?: boolean
  /** Calls a second that ask again for what has just failed. */
  repeats?: number
  /** A circuit breaker: whether it was letting calls through. */
  breaker?: Phase
}

export interface Tick extends Latency {
  second: number
  /** Requests a second sent by Users. */
  offered: number
  /** Requests a second answered successfully. */
  throughput: number
  errorRate: number
  nodes: Record<string, NodeTick>
  /** How each kind of request did in this second alone. */
  types?: Record<string, SecondSummary>
  /** What became of the money taken for what arrived this second. */
  payments?: Payments
}

export interface Payments {
  /** Customers who were charged. */
  charged: number
  /** Of those, how many were charged more than once. */
  twice: number
  /** Of those, how many were answered with an error. */
  toldFailed: number
}

export interface SecondSummary {
  p99Ms: number | null
  errorRate: number
  meets: boolean
}

export interface TypeSummary extends Latency {
  label: string
  errorRate: number
  targetP99Ms: number
  meets: boolean
}

export interface NodeSummary {
  peakArrivals: number
  peakUtilisation: number
  peakQueue: number
  /** Requests turned away over the whole run. */
  rejected: number
}

export interface QueueSummary {
  component: string
  /** For a stream, the box reading it: each has a backlog of its own. */
  reader?: string
  /** The most messages waiting at once. */
  peakBacklog: number
  /** Still waiting when the run ended. */
  left: number
  /** The longest any message had waited, in seconds. */
  oldestS: number
}

export interface LoadResult {
  ticks: Tick[]
  summary: Latency & {
    meanMs: number | null
    errorRate: number
    throughput: number
    types: Record<string, TypeSummary>
    nodes: Record<string, NodeSummary>
  }
  /** Each DSA component that is run, by the box that runs it. */
  work?: (Work & { caller: string; ms: number })[]
  /** Where tokens are counted: about how many each request sends a model. */
  tokens?: { component: string; perRequest: number }[]
  /** Share of lookups that hit, at the busiest second. */
  hitRatios: {
    holder: string
    inMemory: boolean
    key: string
    items: Items | null
    ratio: number
    /** Worked out with the learner's own eviction code, so less exact. */
    own?: boolean
  }[]
  bottleneck: { component: string | null; text: string }
  errors: CodeError[]
  /** How each queue kept up. */
  queues: QueueSummary[]
  /** What broke and what the system did about it. */
  events: Event[]
  cost: CostReport | null
  /** The share of requests the provider's promises cover, by request type. */
  availability: Record<string, number>
}
