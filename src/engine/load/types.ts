// The load run works in two steps. A profile (in the sandbox, because it runs the
// learner's code) finds every path a request can take. The load engine then
// pushes traffic along those paths.
import type { ComponentType } from '../../catalog/types.ts'
import type { CodeError, LogicRequest, ScenarioData } from '../logic/types.ts'
import type { Charge, CostReport } from '../cost/cost.ts'
import type { NetworkRules } from '../network.ts'
import type { Failure, Project, ProjectEdge } from '../project.ts'

/** Databases count reads and writes apart. Everything else only uses 'read'. */
export type Side = 'read' | 'write'

/** What there are many of, so that each has its own key. */
export type Items = 'videos' | 'users'

/** One visit on a path. Calls in one stage run at the same time. */
export interface Visit {
  component: string
  side: Side
  /** Turned away, so it does no work and calls nothing. */
  rejected: boolean
  stages: Visit[][]
  /** The virtual network, when the call goes out through its NAT gateway. */
  via?: string
  /** The NAT gateway was down, so the call never got there. */
  blocked?: boolean
}

/** Something that can go either way, and so splits a request's path. */
export type Decision =
  | { kind: 'call'; component: string; side: Side; ok: boolean }
  | { kind: 'lookup'; group: string; hit: boolean }

export interface Variant {
  decisions: Decision[]
  root: Visit
  /** Answered with a 2xx. */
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
  /** Two examples that differ only in which video or user they are for. */
  samples: [LogicRequest['request'], LogicRequest['request']]
  varies: Items
}

/** What the scenario says about its traffic. */
export interface ScenarioLoad {
  requests: (LoadRequest & { label: string; p99Ms: number; responseKb: number })[]
  /** How many videos and users there are. Made up, so shown to the learner. */
  audience: Record<Items, number> & { skew: number }
  maxErrorRate: number
  /** Extra items the profile's second samples need. */
  data: Pick<ScenarioData, 'database' | 'storage'>
}

/** Everything a profile needs, as plain data that can be sent to the sandbox. */
export interface ProfileJob {
  kind: 'profile'
  seed: number
  design: {
    nodes: { id: string; type: ComponentType; code: string }[]
    edges: ProjectEdge[]
    network?: NetworkRules
  }
  requests: LoadRequest[]
  data: ScenarioData
}

/** How much a component can take, and how long it needs. */
export type NodeModel =
  | {
      /** A pool of servers: requests queue when all are busy. */
      kind: 'pool'
      instances: number
      /** Requests handled at once, across all instances. */
      servers: number
      serviceMs: number
      /** Sigma of the log-normal service time. */
      spread: number
      queueMax: number
      /** Items each instance can keep in memory. For a Cache, the items it holds. */
      memoryItems: number
      /** Requests a second the provider allows. The rest are turned away. */
      maxRps?: number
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
      /** A managed rate limit: the excess is turned away at once. */
      kind: 'limit'
      serviceMs: number
      spread: number
      readRps: number
      writeRps: number
    }

export interface Fleet {
  /** Auto Scaling keeps at least `instances` and at most this many. 0 is off. */
  max: number
  zones: number
  /** Seconds a new server takes to be ready. */
  startS: number
  /** Share of capacity in use above which servers are added. */
  scaleAt: number
  /** Set when every caller goes through a load balancer. */
  balancer: {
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
  hopMs: number
  timeoutMs: number
  failures?: Failure[]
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
}

export interface Tick extends Latency {
  second: number
  /** Requests a second sent by Users. */
  offered: number
  /** Requests a second answered successfully. */
  throughput: number
  errorRate: number
  nodes: Record<string, NodeTick>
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

export interface LoadResult {
  ticks: Tick[]
  summary: Latency & {
    meanMs: number | null
    errorRate: number
    throughput: number
    types: Record<string, TypeSummary>
    nodes: Record<string, NodeSummary>
  }
  /** Share of lookups that hit, at the busiest second. */
  hitRatios: {
    holder: string
    inMemory: boolean
    key: string
    items: Items | null
    ratio: number
  }[]
  bottleneck: { component: string | null; text: string }
  errors: CodeError[]
  /** What broke and what the system did about it. */
  events: Event[]
  cost: CostReport | null
  /** The share of requests the provider's promises cover, by request type. */
  availability: Record<string, number>
}
