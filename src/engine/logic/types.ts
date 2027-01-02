import type { ComponentType } from '../../catalog/types.ts'
import type { DsaHost } from '../../dsa/engine/run.ts'
import type { DsaDesign } from '../../dsa/engine/types.ts'
import type { ScenarioLoad, Side } from '../load/types.ts'
import type { NetworkRules } from '../network.ts'
import type { Project, ProjectEdge } from '../project.ts'
import type { VirtualClock } from './clock.ts'

export interface SimResponse {
  status: number
  body: unknown
}

export type Send = (to: string, message: unknown) => Promise<SimResponse>

/** What a component keeps between requests. Lookups are recorded as hits or misses. */
export interface Memory {
  get: (key: string) => unknown
  set: (key: string, value: unknown) => void
  delete: (key: string) => void
}

export type Handle = (request: unknown, send: Send, memory: Memory) => unknown

/** One visit to a component, with the visits it caused. */
export interface Call {
  component: string
  type: ComponentType
  op?: string
  key?: string
  status: number
  /** Milliseconds since the request left Users. */
  startMs: number
  endMs: number
  calls: Call[]
  memory: { key: string; hit: boolean }[]
  /** About how many tokens a chat sent to a model. */
  tokens?: number
  /** Which tool a model picked by its words, if it picked any, and the words. */
  choice?: { tool?: string; words: string[] }
  /** Whether a check passed what it was given. */
  verdict?: boolean
  /** A person was asked before this ran, and this is what they said. */
  approval?: 'yes' | 'no'
  /** Done after the user already had their answer, as a person was being asked. */
  after?: boolean
  /** Stopped at its function's time limit. */
  timedOut?: boolean
  /** Turned away by a full component. Only in load profiles. */
  rejected?: boolean
  /** The same thing asked again, after a no or a failure. */
  repeat?: boolean
  /** The virtual network, when the call went out through its NAT gateway. */
  via?: string
  /** The NAT gateway was down. Only in load profiles. */
  blocked?: boolean
  /** What a payment provider did with a charge. */
  charge?: Charge
}

export interface Charge {
  /** Which order it is for, if the code said. */
  order?: string
  amount?: number
  /**
   * `repeat` is a key the provider has seen, so nothing new is taken. `failed`
   * never got as far as taking anything.
   */
  result: 'paid' | 'declined' | 'repeat' | 'failed'
  /** Sent with this key. */
  key?: string
  /** Money had already been taken for this order. */
  again?: boolean
  /** The answer never came back. */
  lost?: boolean
}

/** Lets a load profile decide how things turn out, so it can find every path. */
export interface Control {
  /**
   * True turns this call away. `key` is given for a database call. With `once`,
   * one answer serves every such call in the request.
   */
  rejects: (component: string, side: Side, key?: string, once?: boolean) => boolean
  /**
   * True declines a card, loses the answer to a charge, or makes a call fail,
   * which happens `often` of the time.
   */
  happens: (component: string, what: 'declined' | 'lost' | 'fails', often?: number) => boolean
  /** A lookup in a Cache or in memory. Undefined is a miss. */
  lookup: (holder: string, key: string, inMemory: boolean) => { value: unknown } | undefined
  wrote: (
    holder: string,
    key: string,
    inMemory: boolean,
    value: unknown,
    ttlSeconds: number | null,
  ) => void
}

export interface CodeError {
  component: string
  line: number | null
  message: string
}

export interface LogicRequest {
  request: { path: string; token?: string; [field: string]: unknown }
  /** Component types that can receive it from Users, best first. */
  entry: ComponentType[]
  /** The one box to send it to, if Users is connected to it. */
  to?: string
  /** Component types that are unavailable during this request. */
  down?: ComponentType[]
  /** Component types restarted just before it: what they held in memory is gone. */
  restarted?: ComponentType[]
  /** More that arrive at the same moment, each handled by a server of its own. */
  together?: LogicRequest['request'][]
  /** What happened first. The request then starts from a fresh set of components. */
  before?: Before
  /** Each request, here and before, is handled by a server of its own. */
  apart?: boolean
  /** What the payment provider does while this runs, whatever its settings say. */
  provider?: ProviderScript
}

export interface ProviderScript {
  /** Every card is declined. */
  declines?: boolean
  /** What becomes of the first charges, in turn. After them all goes well. */
  first?: ('fail' | 'lost')[]
}

/** One thing that happens before the request a test looks at. */
export type Step =
  | LogicRequest['request']
  /** A connection drops, and nobody is told. */
  | { dies: string }
  /** Sent at the same moment, each handled by a server of its own. */
  | { together: LogicRequest['request'][] }

export interface Before {
  /** Requests sent first, one after another. */
  sent: Step[]
  /** Component types unavailable while they were sent. */
  down?: ComponentType[]
  /** Afterwards, components of these types lost what they held. */
  lost?: ComponentType[]
  /** Every reader of a stream starts again from the oldest event. */
  replay?: boolean
}

/** One thing that crossed between two components while a request was dealt with. */
export interface Move {
  /** A message on its way to a box, its answer on the way back, or a person's yes or no. */
  kind: 'send' | 'answer' | 'person'
  from: string
  to: string
  /** What was sent or answered, as JSON text. With a person, 'yes' or 'no'. */
  data: string
  /** The status of an answer. */
  status?: number
  /** Which call it belongs to, so a message and its answer can be put together. */
  call?: number
  /** Milliseconds since the request left Users. */
  atMs: number
  /** It happened once the user already had an answer. */
  after?: boolean
}

export interface RequestRun {
  response: SimResponse | null
  /** The request as it left Users. */
  trace: Call
  timeMs: number
  /** The first mistake met, in the code or the wiring. */
  error: CodeError | null
  /** What became of the requests sent together with this one. */
  others?: RequestRun[]
  /** What stream readers did with what waited, before this request was sent. */
  caughtUp?: Call[]
  /** What was sent down open connections while this request was dealt with. */
  pushed?: Push[]
  /** Everything sent and answered, in the order it happened. Not in load profiles. */
  moves?: Move[]
  /** What it came to once a person had answered, after the user was told to wait. */
  later?: SimResponse
}

/** One try at sending something to a user. */
export interface Push {
  to: string
  data: unknown
  /** 200, or 410 when the connection is gone. */
  status: number
}

export interface ScenarioData {
  database: Record<string, unknown>
  storage: Record<string, unknown>
  recommendations: unknown
}

export interface ScenarioTest extends LogicRequest {
  id: string
  name: string
  expects: string
  /** Why the run fails this test, or null if it passes. */
  check: (run: RequestRun) => string | null
}

export interface Scenario {
  id: string
  title: string
  brief: string
  createProject: () => Project
  tests: ScenarioTest[]
  data: ScenarioData
  starterCode: Partial<Record<ComponentType, string>>
  /** Starting code for an app server that a queue points to. */
  consumerCode?: string
  /** The same two in Python. */
  python: Pick<Scenario, 'starterCode' | 'consumerCode'>
  /** What the requests are, for the description. Text in `backticks` is code. */
  requestNotes?: string[]
  /** The most it may cost a month for the third star. No stars without one. */
  budgetUsd?: number
  load: ScenarioLoad
  /** What the learner should know about each component in this scenario. */
  notes: Partial<Record<ComponentType, string>>
}

/** The settings that change what a built-in component answers. */
export interface NodeOptions {
  /** How many tools the scripted model asks for before it answers. */
  toolCalls?: number
  /** How many tries the scripted model says no to, when it is a check. */
  rejects?: number
  /** What the model is told about the tools that have a name or a description. */
  tools?: Record<string, { name?: string; description?: string }>
  /** What a tool's work takes, on top of its code. */
  workMs?: number
  /** A function is stopped after this long. */
  timeoutMs?: number
  /** How many calls to it fail in each request, before one works. */
  failsFirst?: number
  /** Asked of a person before an Agent Loop runs it, and what they answer. */
  approval?: 'yes' | 'no'
  /** The length of an embedding. */
  dimensions?: number
  /** How many partitions a stream has. */
  partitions?: number
  /** A DSA component keeps its data between calls. */
  keeps?: boolean
  /**
   * How often a call fails, 0–1: to a payment provider, or to a tool, an agent
   * or an LLM set to fail.
   */
  failShare?: number
  /** How often a payment provider declines a card or loses an answer, 0–1. */
  declineShare?: number
  lostShare?: number
}

/** Everything a logic run needs, as plain data that can be sent to the sandbox. */
export interface LogicJob {
  kind: 'tests'
  /** JavaScript when left out. */
  language?: 'python'
  seed: number
  design: {
    nodes: {
      id: string
      type: ComponentType
      code: string
      options?: NodeOptions
      /** What a DSA component runs. */
      algorithm?: DsaDesign
    }[]
    edges: ProjectEdge[]
    network?: NetworkRules
  }
  requests: LogicRequest[]
  data: ScenarioData
}

export interface LogicHost {
  clock: VirtualClock
  /** Resolves once every pending promise callback has run. */
  nextTurn: () => Promise<void>
  /** Turns a component's code into its handle function, or throws. */
  load: (id: string, code: string) => Handle
  /** Evaluates a block of a DSA component, which is always JavaScript. */
  loadBlock?: DsaHost['load']
  /** The line of a component's code that an error came from. */
  lineOf: (error: unknown, id: string) => number | null
  /** Told before a component's code runs, so a hung run can name it. */
  onEnter?: (request: number, component: string) => void
}
