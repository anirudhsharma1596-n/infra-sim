// The logic run: sends a few requests through the design, running the learner's
// code, and records where each one went. It never evaluates code itself: the
// host does that, inside the sandbox.
import { hopMs, serviceMs } from '../../catalog/facts/latency.ts'
import { components } from '../../catalog/index.ts'
import { isDatabase, sideOf, type ComponentType } from '../../catalog/types.ts'
import { route } from '../network.ts'
import { createRng, type Rng } from '../rng.ts'
import { createAlgorithm } from './algorithm.ts'
import { createBuiltIn, tokensOf, type BuiltIn } from './builtins.ts'
import { describeError, plain, SimError } from './errors.ts'
import { textOf } from './moves.ts'
import { chargeOf, createProvider, orderOf, type Happens, type Provider } from './payment.ts'
import { createStream, type StreamEvent } from './stream.ts'
import type {
  Before,
  Call,
  CodeError,
  Control,
  Handle,
  LogicHost,
  LogicJob,
  LogicRequest,
  Memory,
  Move,
  ProviderScript,
  Push,
  RequestRun,
  SimResponse,
} from './types.ts'

const MAX_CALLS = 200
/** Turns with nothing left to wake before we give up on an answer. */
const MAX_IDLE_TURNS = 100

type Node = LogicJob['design']['nodes'][number]
/** The parts of a job that one request needs. */
type World = Pick<LogicJob, 'design' | 'data' | 'seed'>

const entryNames: Partial<Record<ComponentType, string>> = {
  'api-gateway': 'an API gateway',
  cdn: 'a CDN',
  'load-balancer': 'a load balancer',
  websocket: 'a WebSocket',
}

/** "a, b or c" */
const oneOf = (items: string[]) =>
  items.length > 1 ? `${items.slice(0, -1).join(', ')} or ${items.at(-1)}` : items.join()

/** The call that added an event, and which request it was part of. */
interface Sent {
  record: Call
  index: number
}

type Stream = ReturnType<typeof createStream<Sent>>

interface Held {
  stores: Map<string, BuiltIn>
  streams: Map<string, Stream>
  /** The connections each WebSocket has open. */
  open: Map<string, Set<string>>
  /** What each payment provider remembers. */
  providers: Map<string, Provider>
  /** Where a stream starts counting, so that two profile runs can be told apart. */
  firstOffset: number
  /** Decides what goes wrong by chance. Without it nothing does. */
  chance?: Rng
  /** What a test has the payment provider do, used up as charges arrive. */
  script?: { declines: boolean; left: Fault[] }
}

type Fault = NonNullable<ProviderScript['first']>[number]

const held = (firstOffset = 0, chance?: Rng): Held => ({
  stores: new Map(),
  streams: new Map(),
  open: new Map(),
  providers: new Map(),
  firstOffset,
  chance,
})

/** What lasts from one request to the next. */
function createWorld(job: World, lens: { control?: Control } = {}, kept = held()) {
  const handles = new Map<string, Handle>()
  const memories = new Map<string, Map<string, unknown>>()
  /** DSA components that keep their data, by the server calling and the box. */
  const algorithms = new Map<string, ReturnType<typeof createAlgorithm>>()
  const { stores, streams, open, providers, chance } = kept

  const streamFor = (node: Node) => {
    let stream = streams.get(node.id)
    if (!stream) {
      stream = createStream<Sent>(node.options?.partitions ?? 1, kept.firstOffset)
      streams.set(node.id, stream)
    }
    return stream
  }

  const connectionsOf = (id: string) => {
    let connections = open.get(id)
    if (!connections) open.set(id, (connections = new Set()))
    return connections
  }

  /** Whether something that happens so often happens this time. */
  const strikes = (share = 0) => share > 0 && !!chance && chance() < share

  const providerFor = (node: Node) => {
    let provider = providers.get(node.id)
    if (!provider) providers.set(node.id, (provider = createProvider()))
    return provider
  }

  return {
    handles,
    streamFor,
    connectionsOf,
    /** From here on the provider does as the script says, if there is one. */
    follow(script?: ProviderScript) {
      kept.script = script && { declines: !!script.declines, left: [...(script.first ?? [])] }
    },
    /** Whether a call to a box set to fail by chance does so this time. */
    breaks(node: Node) {
      const often = node.options?.failShare ?? 0
      if (!often) return false
      return lens.control ? lens.control.happens(node.id, 'fails', often) : strikes(often)
    },
    /** What the script has in store for the charge now arriving. */
    nextFault: () => kept.script?.left.shift(),
    /** A provider that fails takes nothing. A profile turns the call away instead. */
    fails(node: Node, fault?: Fault) {
      if (kept.script) return fault === 'fail'
      return !lens.control && strikes(node.options?.failShare)
    },
    /** What a payment provider answers to a charge that reached it. */
    pay(node: Node, message: unknown, request: object, fault?: Fault) {
      const share = { declined: node.options?.declineShare, lost: node.options?.lostShare }
      const happens: Happens = (what) => {
        const { script } = kept
        if (script) return what === 'declined' ? script.declines : fault === 'lost'
        if (!share[what]) return false
        return lens.control ? lens.control.happens(node.id, what) : strikes(share[what])
      }
      return providerFor(node)(message, happens, request)
    },
    /** A connection is lost, and no server hears of it. */
    drop: (connection: string) => open.forEach((connections) => connections.delete(connection)),
    /** The same stores behind servers of their own: their code and memory start fresh. */
    apart: () => createWorld(job, lens, kept),
    /** Components of these types go back to what they held at the start. */
    lose(types: ComponentType[]) {
      for (const node of job.design.nodes) if (types.includes(node.type)) stores.delete(node.id)
    },
    /** Every reader of every stream starts again from the oldest event. */
    rewind: () => streams.forEach((stream) => stream.rewind()),
    /** Starts a component afresh: its code is read again and its memory is empty. */
    forget(id: string) {
      handles.delete(id)
      memories.delete(id)
      for (const key of algorithms.keys()) if (key.startsWith(`${id}|`)) algorithms.delete(key)
    },
    /** A DSA component as one server has it. It starts empty unless it keeps its data. */
    algorithmFor(caller: Node, node: Node, make: () => ReturnType<typeof createAlgorithm>) {
      if (!node.options?.keeps) return make()
      const key = `${caller.id}|${node.id}`
      let algorithm = algorithms.get(key)
      if (!algorithm) algorithms.set(key, (algorithm = make()))
      return algorithm
    },
    storeFor(node: Node) {
      let store = stores.get(node.id)
      if (!store) stores.set(node.id, (store = createBuiltIn(node.type, job.data, node.options)))
      return store
    },
    memoryFor(node: Node, record: Call): Memory {
      let kept = memories.get(node.id)
      if (!kept) memories.set(node.id, (kept = new Map()))
      const items = kept
      return {
        get: (key) => {
          const { control } = lens
          if (control) {
            const found = control.lookup(node.id, String(key), true)
            record.memory.push({ key: String(key), hit: !!found })
            return found?.value
          }
          const hit = items.has(String(key))
          record.memory.push({ key: String(key), hit })
          return items.get(String(key))
        },
        set: (key, value) => {
          items.set(String(key), value)
          lens.control?.wrote(node.id, String(key), true, value, null)
        },
        delete: (key) => void items.delete(String(key)),
      }
    },
    /** What a built-in component answers. A profile decides what a Cache holds. */
    answer(node: Node, message: unknown, now: number): SimResponse {
      const { op, key, value, ttlSeconds } = (message ?? {}) as Record<string, unknown>
      const { control } = lens
      const cached = control && node.type === 'cache' && typeof key === 'string'
      if (cached && op === 'get') {
        const found = control.lookup(node.id, key, false)
        return found ? { status: 200, body: found.value } : { status: 404, body: null }
      }
      const response = this.storeFor(node)(message, now)
      if (cached && op === 'set' && response.status === 200) {
        // A TTL below zero has already expired.
        const ttl = typeof ttlSeconds === 'number' ? Math.max(0, ttlSeconds) : null
        control.wrote(node.id, key, false, value ?? null, ttl)
      }
      return response
    },
  }
}

function connectionError(job: World, from: Node, to: string): SimError {
  if (job.design.nodes.some((node) => node.id === to)) {
    return new SimError(
      `${from.id} isn't connected to "${to}". Draw an arrow between them on the canvas first.`,
    )
  }
  const reachable = job.design.edges.filter((edge) => edge.from === from.id).map((edge) => edge.to)
  const can = reachable.length ? `can call: ${reachable.join(', ')}.` : "can't call anything yet."
  return new SimError(`There is no component called "${to}". ${from.id} ${can}`)
}

function asResponse(result: unknown): SimResponse {
  const { status, body } = (result ?? {}) as Partial<SimResponse>
  if (typeof status !== 'number' || !Number.isInteger(status)) {
    throw new SimError('handle must return { status, body }.')
  }
  return { status, body: plain(body, 'The body') }
}

type Sandbox = ReturnType<typeof createWorld>

/** Lets the people asked give their answers. True if any were waiting. */
type Release = () => boolean

/** Moves the clock on until it is all answered, or nothing is left to wake. */
async function wait(host: LogicHost, answered: () => boolean, release: Release) {
  let idle = 0
  while (!answered() && idle < MAX_IDLE_TURNS) {
    await host.nextTurn()
    // A person answers only once there is nothing else left to do.
    if (!answered()) idle = host.clock.advance() || release() ? 0 : idle + 1
  }
}

/** Lets calls that nobody waited for finish. */
async function drain(host: LogicHost, release: Release) {
  do await host.nextTurn()
  while (host.clock.advance() || release())
}

/** Boxes that can be set to fail, to see what their caller does. */
const canBreak: ReadonlySet<ComponentType> = new Set(['tool', 'agent', 'ai-model'])

/** Adds a message to a stream, which answers with where it went. */
function write(stream: Stream, message: unknown, sent: Sent): SimResponse {
  const { key, value } = (message ?? {}) as Record<string, unknown>
  if (value === undefined || (key !== undefined && key !== null && typeof key !== 'string')) {
    return { status: 400, body: 'Kafka understands { key, value }, and the key is text' }
  }
  const { partition, offset } = stream.write(key ?? null, value, sent)
  return { status: 202, body: { partition, offset } }
}

/** Sends something down an open connection. */
function push(connections: Set<string>, message: unknown, pushed: Push[]): SimResponse {
  const { to, data } = (message ?? {}) as Record<string, unknown>
  if (typeof to !== 'string' || data === undefined) {
    return { status: 400, body: 'A WebSocket understands { to: connection, data }' }
  }
  const status = connections.has(to) ? 200 : 410
  pushed.push({ to, data, status })
  return { status, body: status === 200 ? null : `${to} isn't connected` }
}

/**
 * Sends one request on its way. It gets nowhere until the clock is moved on.
 * With `quiet`, nothing is sent: the readers of streams only catch up.
 */
function startRequest(
  job: World,
  host: LogicHost,
  world: Sandbox,
  item: LogicRequest,
  index: number,
  control?: Control,
  quiet = false,
) {
  const { clock } = host
  const start = clock.now
  const users = job.design.nodes.find((node) => node.type === 'users')!
  const trace: Call = {
    component: users.id,
    type: 'users',
    status: 0,
    startMs: 0,
    endMs: 0,
    calls: [],
    memory: [],
  }
  let error: CodeError | null = null
  let calls = 0
  let running = users.id
  for (const node of job.design.nodes) {
    if (item.restarted?.includes(node.type)) world.forget(node.id)
  }
  /** Messages on queues and notifications, handed over once Users has an answer. */
  const messages: { from: Node; message: unknown; record: Call }[] = []
  const pushed: Push[] = []
  /** What crossed between components. A load profile has no use for it. */
  const moves: Move[] | null = control ? null : []
  /** Users has had its answer, so what happens now is after it. */
  let answered = false
  /** Handing on an event an earlier request sent, which isn't part of this one. */
  let muted = false
  /** How many times each box has been called, for those that fail at first. */
  const tried = new Map<string, number>()
  /** Boxes a person has said yes to, so trying one again doesn't ask twice. */
  const allowed = new Set<string>()
  /** Calls waiting for a person to answer. */
  const asking: { component: string; answer: () => void }[] = []
  /** The user has been told to wait, so what runs from now on is after that. */
  let late = false
  let early: { answer: SimResponse; at: number } | undefined
  const ask = (component: string) =>
    new Promise<void>((answer) => asking.push({ component, answer }))

  function track(
    call: number,
    kind: Move['kind'],
    from: string,
    to: string,
    value: unknown,
    status?: number,
  ) {
    if (!moves || muted) return
    moves.push({
      kind,
      from,
      to,
      data: kind === 'person' ? String(value) : textOf(value),
      ...(status !== undefined && { status }),
      call,
      atMs: clock.now - start,
      ...((late || answered) && { after: true }),
    })
  }

  const calledBy = (from: Node, to: string) =>
    job.design.edges.some((edge) => edge.from === from.id && edge.to === to)
      ? job.design.nodes.find((node) => node.id === to)
      : undefined

  async function runCode(node: Node, request: unknown, record: Call): Promise<SimResponse> {
    running = node.id
    host.onEnter?.(index, node.id)
    try {
      let handle = world.handles.get(node.id)
      if (!handle) world.handles.set(node.id, (handle = host.load(node.id, node.code)))
      const send = (to: string, message: unknown) => call(node, to, message, record)
      return asResponse(await handle(request, send, world.memoryFor(node, record)))
    } catch (thrown) {
      // Remembered even if the caller ignores the failure: it is a bug to fix.
      error ??= {
        component: node.id,
        line: host.lineOf(thrown, node.id),
        message: describeError(thrown),
      }
      return { status: 500, body: `${node.id} failed` }
    }
  }

  /** A load balancer, a rate limiter or a circuit breaker passes the request on, unchanged. */
  async function forward(node: Node, request: unknown, record: Call): Promise<SimResponse> {
    const group = job.design.edges.find((edge) => edge.from === node.id)
    if (!group) {
      error ??= {
        component: node.id,
        line: null,
        message:
          node.type === 'rate-limiter' || node.type === 'circuit-breaker'
            ? `${node.id} has nothing behind it. Draw an arrow from it to what it protects.`
            : `${node.id} has no servers behind it. Draw an arrow from it to an app server.`,
      }
      return { status: 503, body: `${node.id} has nowhere to send the request` }
    }
    try {
      return await call(node, group.to, request, record)
    } catch (thrown) {
      error ??= { component: node.id, line: null, message: describeError(thrown) }
      return { status: 500, body: `${node.id} failed` }
    }
  }

  /** Runs a DSA component inside the server that calls it. */
  function runAlgorithm(caller: Node, node: Node, message: unknown): SimResponse {
    running = node.id
    const enter = () => host.onEnter?.(index, node.id)
    // Block ids are only unique within the component, so they go under its own.
    const named = (block: string) => `${node.id}-${block}`
    const call = world.algorithmFor(caller, node, () =>
      createAlgorithm(node.algorithm ?? { blocks: [], wires: [] }, {
        load: (block, source) => {
          if (!host.loadBlock) throw new SimError('A DSA component can’t run here.')
          return host.loadBlock(named(block), source)
        },
        lineOf: (thrown, block) => host.lineOf(thrown, named(block)),
        onEnter: enter,
      }),
    )
    enter()
    const { response, problem } = call(message)
    if (problem) error ??= { component: node.id, line: null, message: problem }
    return response
  }

  /** A WebSocket passes on what a user sends, and keeps track of who is connected. */
  async function receive(node: Node, request: unknown, record: Call): Promise<SimResponse> {
    const { path, connection } = (request ?? {}) as Record<string, unknown>
    const connections = world.connectionsOf(node.id)
    // A closed connection is closed before anyone hears of it.
    if (path === '/disconnect' && typeof connection === 'string') connections.delete(connection)
    const response = await forward(node, request, record)
    // A connection is only open once /connect has been accepted.
    const accepted = response.status >= 200 && response.status < 300
    if (path === '/connect' && typeof connection === 'string' && accepted) {
      connections.add(connection)
    }
    return response
  }

  /** What each call asked for, to tell when it is asked for again. */
  const asks = new WeakMap<Call, string>()

  /** Marks a call that asks again for what has just been refused or has failed. */
  function noteRepeat(parent: Call, record: Call, message: unknown) {
    // A new key each time is still the same payment being tried again.
    const charging = (message as { op?: unknown } | null)?.op === 'charge'
    const ask = charging ? { ...(message as object), key: undefined } : message
    const said = JSON.stringify(ask) ?? ''
    const again = parent.calls.some(
      (other) =>
        other !== record &&
        other.component === record.component &&
        asks.get(other) === said &&
        // A declined card is a "no" too.
        (other.status >= 500 || other.status === 429 || other.status === 402),
    )
    if (again) record.repeat = true
    asks.set(record, said)
  }

  // Checks happen before the first await, so an error's stack shows the
  // learner's line.
  async function call(from: Node, to: string, message: unknown, parent: Call) {
    const target = calledBy(from, to)
    if (!target) throw connectionError(job, from, to)
    const path = route(job.design, from.id, target.id)
    if (!path.ok) throw new SimError(path.reason)
    calls += 1
    const number = calls
    if (calls > MAX_CALLS) {
      throw new SimError(`There were more than ${MAX_CALLS} calls for one request. Is it a loop?`)
    }
    const copy = plain(message, 'A message')
    const { op, key, messages: said, question, answer } = (copy ?? {}) as Record<string, unknown>
    const chat = target.type === 'ai-model' && op === 'chat' && Array.isArray(said)
    /** What a model reads to check an answer. */
    const judged =
      target.type === 'ai-model' && op === 'judge'
        ? [{ content: question }, { content: answer }]
        : null
    // Code sending to a WebSocket is sending to a user. Anything else is passed on.
    const out = target.type === 'websocket' && components[from.type].runtime === 'user-code'
    const record: Call = {
      component: target.id,
      type: target.type,
      ...(out && { op: 'push' }),
      ...(!out && typeof op === 'string' && { op }),
      ...(typeof key === 'string' && { key }),
      status: 0,
      startMs: clock.now - start,
      endMs: 0,
      calls: [],
      memory: [],
      ...(late && { after: true }),
      ...(chat && { tokens: tokensOf(said) }),
      ...(judged && { tokens: tokensOf(judged) }),
    }
    parent.calls.push(record)
    const side = sideOf(target.type, typeof op === 'string' ? op : undefined)
    if (path.via) {
      record.via = path.via
      // A profile also finds out what happens when the NAT gateway is down.
      if (control?.rejects(path.via, 'read')) record.blocked = record.rejected = true
    }
    const asked = isDatabase(target.type) ? record.key : undefined
    const breaker = target.type === 'circuit-breaker'
    // A breaker and a DSA component are code inside the server that calls them.
    const inside = breaker || target.type === 'algorithm'
    // A breaker is open or it isn't, for all that one request asks of it.
    const once = out || breaker
    noteRepeat(parent, record, copy)
    // An Agent Loop asks a person before it runs some of its boxes.
    const approval = from.type === 'agent-loop' ? target.options?.approval : undefined
    if (approval && !(record.repeat && allowed.has(target.id))) {
      record.approval = approval
      await ask(target.id)
      if (late) record.after = true
    }
    const refused = record.approval === 'no'
    if (record.approval === 'yes') allowed.add(target.id)
    if (record.approval) track(number, 'person', from.id, target.id, record.approval)
    // Noted before the box has it, as its code may change what it was given.
    if (!refused) track(number, 'send', from.id, target.id, copy)
    const turned =
      !refused && target.type !== 'algorithm' && control?.rejects(target.id, side, asked, once)
    if (!record.blocked && turned) record.rejected = true

    // A call to either never leaves the server.
    const wireMs = inside || refused ? 0 : hopMs.value
    await clock.sleep(wireMs)
    const { runtime } = components[target.type]
    const began = clock.now
    const limit = target.options?.timeoutMs
    const work = serviceMs[target.type].value + (target.options?.workMs ?? 0)
    // A function whose work alone takes too long is stopped before it ends.
    const over = limit !== undefined && work > limit
    await clock.sleep(refused ? 0 : over ? limit : work)
    const paying = target.type === 'payment'
    const fault = paying ? world.nextFault() : undefined
    const flaky = !refused && !record.rejected && canBreak.has(target.type)
    const count = flaky ? (tried.get(target.id) ?? 0) + 1 : 0
    if (flaky) tried.set(target.id, count)
    const broken =
      flaky && (count <= (target.options?.failsFirst ?? 0) || world.breaks(target))
    let response: SimResponse
    if (refused) {
      response = { status: 403, body: 'A person said no' }
    } else if (broken) {
      response = { status: 503, body: `${target.id} failed, as it is set to` }
      delete record.tokens
    } else if (record.rejected && (target.type === 'rate-limiter' || out)) {
      response = { status: 429, body: 'Too many requests' }
    } else if (record.rejected && breaker) {
      response = { status: 503, body: 'The circuit breaker is open' }
    } else if (
      record.rejected ||
      item.down?.includes(target.type) ||
      (paying && world.fails(target, fault))
    ) {
      response = { status: 503, body: `${components[target.type].label} is unavailable` }
      const asked = paying ? orderOf(copy) : null
      if (asked) record.charge = chargeOf(asked, 'failed')
    } else if (over) {
      response = { status: 504, body: '' }
    } else if (runtime === 'user-code') {
      response = await runCode(target, copy, record)
    } else if (target.type === 'algorithm') {
      response = runAlgorithm(from, target, copy)
    } else if (out) {
      response = push(world.connectionsOf(target.id), copy, pushed)
    } else if (target.type === 'websocket') {
      response = await receive(target, copy, record)
    } else if (runtime === 'forward') {
      response = await forward(target, copy, record)
    } else if (target.type === 'stream') {
      response = write(world.streamFor(target), copy, { record, index })
    } else if (paying) {
      const { response: answer, charge } = world.pay(target, copy, trace, fault)
      response = answer
      if (charge) record.charge = charge
    } else {
      response = world.answer(target, copy, clock.now)
      const holds = target.type === 'queue' || target.type === 'notifications'
      if (holds && response.status === 202) messages.push({ from: target, message: copy, record })
    }
    // Its work done, or what it waited for, may have taken it past its limit.
    if (limit !== undefined && !refused && !broken && (over || clock.now - began > limit)) {
      record.timedOut = true
      response = { status: 504, body: `${target.id} was stopped: it ran past its time limit` }
    }
    await clock.sleep(wireMs)

    if (chat) {
      const { tool, matched } = (response.body ?? {}) as { tool?: unknown; matched?: unknown }
      if (Array.isArray(matched)) {
        const words = matched.map(String)
        record.choice = { ...(typeof tool === 'string' && { tool }), words }
      }
    }
    if (op === 'judge') {
      const { pass } = (response.body ?? {}) as { pass?: unknown }
      if (typeof pass === 'boolean') record.verdict = pass
    }
    record.status = response.status
    record.endMs = clock.now - start
    if (!refused) track(number, 'answer', target.id, from.id, response.body, response.status)
    if (from.id === users.id) answered = true
    // The caller's code carries on from here.
    if (components[from.type].runtime === 'user-code' && running !== from.id) {
      running = from.id
      host.onEnter?.(index, from.id)
    }
    return plain(response, 'A response') as SimResponse
  }

  const finish = (
    response: SimResponse | null,
    timeMs: number,
    later?: SimResponse,
  ): RequestRun => {
    trace.status = response?.status ?? 0
    trace.endMs = timeMs
    return {
      response,
      trace,
      timeMs,
      error,
      ...(pushed.length > 0 && { pushed }),
      ...(later && { later }),
      ...(moves && moves.length > 0 && { moves }),
    }
  }

  const chosen = item.to === undefined ? undefined : calledBy(users, item.to)
  // A rate limiter only passes requests on, so it can stand in front of any of these.
  const entry =
    chosen ??
    [...item.entry, 'rate-limiter' as const]
      .flatMap((type) => job.design.nodes.filter((node) => node.type === type))
      .find((node) => calledBy(users, node.id))
  if (!entry && !quiet) {
    const wanted = item.entry.map((type) => entryNames[type] ?? components[type].label)
    error = {
      component: users.id,
      line: null,
      message: `Users isn't connected to ${oneOf(wanted)}, so this request has nowhere to go.`,
    }
  }

  let response: SimResponse | undefined
  let timeMs = 0

  /** Makes a call, and notes the answer and the moment it came. */
  function begin(from: Node, to: string, message: unknown, record: Call) {
    const made: { answer?: SimResponse; at: number } = { at: 0 }
    const note = (answer: SimResponse) => {
      made.answer = answer
      made.at = clock.now - start
    }
    void call(from, to, message, record).then(note, (thrown) => {
      error ??= { component: running, line: null, message: describeError(thrown) }
      note({ status: 500, body: null })
    })
    return made
  }

  const first = entry && !quiet ? begin(users, entry.id, item.request, trace) : undefined

  const neverAnswered = () => {
    error ??= {
      component: running,
      line: null,
      message: `${running} never answered. Is it waiting for something that never happens?`,
    }
  }

  /** With nothing else going on, whoever is being asked gives their answer. */
  function release(): boolean {
    if (asking.length === 0) return false
    // Nobody can keep the user waiting while a person decides.
    if (first && !first.answer && !early) {
      const waitingForApproval = asking.map((item) => item.component)
      early = {
        answer: { status: 202, body: { waitingForApproval } },
        at: clock.now - start + hopMs.value,
      }
      moves?.push({
        kind: 'answer',
        from: entry!.id,
        to: users.id,
        data: textOf(early.answer.body),
        status: early.answer.status,
        atMs: early.at,
      })
      late = true
    }
    for (const { answer } of asking.splice(0)) answer()
    return true
  }

  /** Gives a message or an event to the box behind it, and waits for that. */
  async function hand(from: Node, to: string, message: unknown, record: Call) {
    running = from.id
    const made = begin(from, to, message, record)
    await wait(host, () => made.answer !== undefined, release)
    if (!made.answer) neverAnswered()
    await drain(host, release)
    return made.answer
  }

  /** Partitions a reader failed in. It tries them again after a later request. */
  const stuck = new Set<string>()

  /** Every box a stream points to reads what it hasn't. True if any had something. */
  async function readStreams(): Promise<boolean> {
    let read = false
    for (const node of job.design.nodes) {
      if (node.type !== 'stream') continue
      const stream = world.streamFor(node)
      for (const { from, to } of job.design.edges) {
        if (from !== node.id) continue
        for (const partition of stream.unread(to)) {
          const place = `${node.id}|${to}|${partition}`
          if (stuck.has(place)) continue
          for (let next = stream.next(to, partition); next; next = stream.next(to, partition)) {
            read = true
            // An event from an earlier request isn't part of this one's path.
            // While only catching up, that work is the path.
            const { record, index: sentBy } = next.extra
            const under = !quiet && sentBy === index ? record : { ...record, calls: [] }
            if (quiet) trace.calls.push(under)
            const event: StreamEvent = next.event
            muted = under !== record
            const answer = await hand(node, to, event, under)
            muted = false
            if (!answer || answer.status < 200 || answer.status >= 300) {
              stuck.add(place)
              break
            }
            stream.done(to, partition)
          }
        }
      }
    }
    return read
  }

  /** Hands over what was left on queues and streams, and whatever that leads to. */
  async function deliver() {
    let next = 0
    do {
      // Whoever takes a message may send others, which join the end.
      for (; next < messages.length; next++) {
        const { from, message, record } = messages[next]!
        // A queue has one consumer: with none, the message stays where it is. A
        // notification gives a copy to everything it points to.
        const takers = job.design.edges.filter((edge) => edge.from === from.id)
        for (const { to } of from.type === 'queue' ? takers.slice(0, 1) : takers) {
          await hand(from, to, message, record)
        }
      }
    } while ((await readStreams()) || next < messages.length)
  }

  return {
    answered: () => !first || first.answer !== undefined || early !== undefined,
    release,

    /** Once answered, or given up on: hands over what was left on queues. */
    async end(): Promise<RequestRun> {
      if (!first) {
        if (quiet) await deliver()
        return finish(null, 0)
      }
      response = early ? early.answer : first.answer
      if (!response) {
        neverAnswered()
        return finish(null, clock.now - start)
      }
      timeMs = early ? early.at : first.at
      const later = early ? first.answer : undefined
      if (early && !later) neverAnswered()
      await deliver()
      return finish(response, timeMs, later)
    },
  }
}

/** Requests that arrive at the same moment, each in the world given for it. */
async function runTogether(
  job: World,
  host: LogicHost,
  items: { item: LogicRequest; world: Sandbox }[],
  index: number,
  control?: Control,
): Promise<RequestRun[]> {
  const sent = items.map(({ item, world }) =>
    startRequest(job, host, world, item, index, control),
  )
  const release = () => sent.map((request) => request.release()).some(Boolean)
  await wait(host, () => sent.every((request) => request.answered()), release)
  // Without counting their time.
  await drain(host, release)

  const runs: RequestRun[] = []
  for (const request of sent) runs.push(await request.end())
  return runs
}

async function runRequest(
  job: World,
  host: LogicHost,
  world: Sandbox,
  item: LogicRequest,
  index: number,
  control?: Control,
): Promise<RequestRun> {
  const [run] = await runTogether(job, host, [{ item, world }], index, control)
  return run!
}

/** Lets every reader of a stream read what it hasn't, with nothing new sent. */
function catchUp(
  job: World,
  host: LogicHost,
  world: Sandbox,
  item: LogicRequest,
  index: number,
): Promise<RequestRun> {
  return startRequest(job, host, world, item, index, undefined, true).end()
}

/** A request with something before it, in a world of its own. */
async function runAfter(
  job: World,
  host: LogicHost,
  item: LogicRequest,
  { sent, down, lost, replay }: Before,
  index: number,
): Promise<RequestRun> {
  const world = createWorld(job, {}, held(0, createRng(job.seed)))
  world.follow(item.provider)
  const server = () => (item.apart ? world.apart() : world)
  let earlier: CodeError | null = null
  for (const step of sent) {
    if ('dies' in step) {
      world.drop(step.dies as string)
      continue
    }
    const together = 'together' in step ? (step.together as LogicRequest['request'][]) : null
    const items = (together ?? [step as LogicRequest['request']]).map((request) => ({
      item: { ...item, request, down },
      world: together ? world.apart() : server(),
    }))
    for (const run of await runTogether(job, host, items, index)) earlier ??= run.error
  }
  if (lost) world.lose(lost)
  if (replay) world.rewind()
  // What waited is read before anything new is sent.
  const read = await catchUp(job, host, server(), item, index)
  const run = await runRequest(job, host, server(), item, index)
  const caughtUp = read.trace.calls
  return {
    ...run,
    error: earlier ?? read.error ?? run.error,
    ...(caughtUp.length > 0 && { caughtUp }),
  }
}

/**
 * One request against a fresh set of components, for a load profile. Anything in
 * `first`, and with more than one turn the earlier ones, is sent first with
 * everything working, and the last is the one recorded.
 */
export async function runOne(
  job: World,
  host: LogicHost,
  item: LogicRequest,
  index: number,
  control: Control,
  turns = 1,
  firstOffset = 0,
  first: LogicRequest['request'][] = [],
): Promise<RequestRun> {
  const lens: { control?: Control } = {}
  const world = createWorld(job, lens, held(firstOffset))
  for (const request of first) await runRequest(job, host, world, { ...item, request }, index)
  for (let turn = 1; turn < turns; turn++) await runRequest(job, host, world, item, index)
  lens.control = control
  return runRequest(job, host, world, item, index, control)
}

export async function runLogic(job: LogicJob, host: LogicHost): Promise<RequestRun[]> {
  const world = createWorld(job, {}, held(0, createRng(job.seed)))
  const runs: RequestRun[] = []
  // One after another, so a later request finds what an earlier one cached.
  for (const [index, request] of job.requests.entries()) {
    const { together = [], before } = request
    if (before) {
      runs.push(await runAfter(job, host, request, before, index))
      continue
    }
    world.follow(request.provider)
    if (together.length === 0) {
      runs.push(await runRequest(job, host, world, request, index))
      continue
    }
    const items = [request.request, ...together].map((asked) => ({
      item: { ...request, request: asked },
      world: world.apart(),
    }))
    const [first, ...others] = await runTogether(job, host, items, index)
    const error = first!.error ?? others.find((run) => run.error)?.error ?? null
    runs.push({ ...first!, error, others })
  }
  return runs
}
