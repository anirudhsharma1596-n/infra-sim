// The logic run: sends a few requests through the design, running the learner's
// code, and records where each one went. It never evaluates code itself: the
// host does that, inside the sandbox.
import { hopMs, serviceMs } from '../../catalog/facts/latency.ts'
import { components } from '../../catalog/index.ts'
import { isDatabase, sideOf, type ComponentType } from '../../catalog/types.ts'
import { route } from '../network.ts'
import { createBuiltIn, tokensOf, type BuiltIn } from './builtins.ts'
import { describeError, plain, SimError } from './errors.ts'
import type {
  Call,
  CodeError,
  Control,
  Handle,
  LogicHost,
  LogicJob,
  LogicRequest,
  Memory,
  RequestRun,
  SimResponse,
} from './types.ts'

const MAX_CALLS = 200
/** Turns with nothing left to wake before we give up on an answer. */
const MAX_IDLE_TURNS = 100

type Node = LogicJob['design']['nodes'][number]
/** The parts of a job that one request needs. */
type World = Pick<LogicJob, 'design' | 'data'>

const entryNames: Partial<Record<ComponentType, string>> = {
  'api-gateway': 'an API gateway',
  cdn: 'a CDN',
  'load-balancer': 'a load balancer',
}

/** "a, b or c" */
const oneOf = (items: string[]) =>
  items.length > 1 ? `${items.slice(0, -1).join(', ')} or ${items.at(-1)}` : items.join()

/** What lasts from one request to the next. */
function createWorld(job: World, lens: { control?: Control } = {}) {
  const handles = new Map<string, Handle>()
  const stores = new Map<string, BuiltIn>()
  const memories = new Map<string, Map<string, unknown>>()

  return {
    handles,
    /** Starts a component afresh: its code is read again and its memory is empty. */
    forget(id: string) {
      handles.delete(id)
      memories.delete(id)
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

async function runRequest(
  job: World,
  host: LogicHost,
  world: ReturnType<typeof createWorld>,
  item: LogicRequest,
  index: number,
  control?: Control,
): Promise<RequestRun> {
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
  /** Messages put on queues, handed over once Users has an answer. */
  const messages: { queue: Node; message: unknown; record: Call }[] = []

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

  /** A load balancer passes the request on to its server, unchanged. */
  async function forward(node: Node, request: unknown, record: Call): Promise<SimResponse> {
    const group = job.design.edges.find((edge) => edge.from === node.id)
    if (!group) {
      error ??= {
        component: node.id,
        line: null,
        message: `${node.id} has no servers behind it. Draw an arrow from it to an app server.`,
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

  // Checks happen before the first await, so an error's stack shows the
  // learner's line.
  async function call(from: Node, to: string, message: unknown, parent: Call) {
    const target = calledBy(from, to)
    if (!target) throw connectionError(job, from, to)
    const path = route(job.design, from.id, target.id)
    if (!path.ok) throw new SimError(path.reason)
    calls += 1
    if (calls > MAX_CALLS) {
      throw new SimError(`There were more than ${MAX_CALLS} calls for one request. Is it a loop?`)
    }
    const copy = plain(message, 'A message')
    const { op, key, messages: said } = (copy ?? {}) as Record<string, unknown>
    const chat = target.type === 'ai-model' && op === 'chat' && Array.isArray(said)
    const record: Call = {
      component: target.id,
      type: target.type,
      ...(typeof op === 'string' && { op }),
      ...(typeof key === 'string' && { key }),
      status: 0,
      startMs: clock.now - start,
      endMs: 0,
      calls: [],
      memory: [],
      ...(chat && { tokens: tokensOf(said) }),
    }
    parent.calls.push(record)
    const side = sideOf(target.type, typeof op === 'string' ? op : undefined)
    if (path.via) {
      record.via = path.via
      // A profile also finds out what happens when the NAT gateway is down.
      if (control?.rejects(path.via, 'read')) record.blocked = record.rejected = true
    }
    const asked = isDatabase(target.type) ? record.key : undefined
    if (!record.blocked && control?.rejects(target.id, side, asked)) record.rejected = true

    await clock.sleep(hopMs.value)
    await clock.sleep(serviceMs[target.type].value)
    const { runtime } = components[target.type]
    let response: SimResponse
    if (record.rejected || item.down?.includes(target.type)) {
      response = { status: 503, body: `${components[target.type].label} is unavailable` }
    } else if (runtime === 'user-code') {
      response = await runCode(target, copy, record)
    } else if (runtime === 'forward') {
      response = await forward(target, copy, record)
    } else {
      response = world.answer(target, copy, clock.now)
      if (target.type === 'queue' && response.status === 202) {
        messages.push({ queue: target, message: copy, record })
      }
    }
    await clock.sleep(hopMs.value)

    record.status = response.status
    record.endMs = clock.now - start
    // The caller's code carries on from here.
    if (components[from.type].runtime === 'user-code' && running !== from.id) {
      running = from.id
      host.onEnter?.(index, from.id)
    }
    return plain(response, 'A response') as SimResponse
  }

  const finish = (response: SimResponse | null, timeMs: number): RequestRun => {
    trace.status = response?.status ?? 0
    trace.endMs = timeMs
    return { response, trace, timeMs, error }
  }

  const chosen = item.to === undefined ? undefined : calledBy(users, item.to)
  const entry =
    chosen ??
    item.entry
      .flatMap((type) => job.design.nodes.filter((node) => node.type === type))
      .find((node) => calledBy(users, node.id))
  if (!entry) {
    const wanted = item.entry.map((type) => entryNames[type] ?? components[type].label)
    error = {
      component: users.id,
      line: null,
      message: `Users isn't connected to ${oneOf(wanted)}, so this request has nowhere to go.`,
    }
    return finish(null, 0)
  }

  /** Runs a call, moving the clock on until it is answered, if it ever is. */
  async function settle(from: Node, to: string, message: unknown, record: Call) {
    let answer: SimResponse | undefined
    void call(from, to, message, record).then(
      (response) => (answer = response),
      (thrown) => {
        error ??= { component: running, line: null, message: describeError(thrown) }
        answer = { status: 500, body: null }
      },
    )

    let idle = 0
    while (!answer && idle < MAX_IDLE_TURNS) {
      await host.nextTurn()
      if (!answer) idle = clock.advance() ? 0 : idle + 1
    }
    if (!answer) {
      error ??= {
        component: running,
        line: null,
        message: `${running} never answered. Is it waiting for something that never happens?`,
      }
    }
    return answer
  }

  /** Lets calls that nobody waited for finish. */
  async function drain() {
    do await host.nextTurn()
    while (clock.advance())
  }

  const response = await settle(users, entry.id, item.request, trace)
  if (!response) return finish(null, clock.now - start)
  const timeMs = clock.now - start
  // Without counting their time.
  await drain()

  // A consumer may put messages on a further queue, which join the end.
  for (let i = 0; i < messages.length; i++) {
    const { queue, message, record } = messages[i]!
    const consumer = job.design.edges.find((edge) => edge.from === queue.id)
    // With nothing to take it, a message stays where it is.
    if (!consumer) continue
    running = queue.id
    await settle(queue, consumer.to, message, record)
    await drain()
  }

  return finish(response, timeMs)
}

/**
 * One request against a fresh set of components, for a load profile. With more
 * than one turn, the earlier ones are sent first, with everything working, and
 * the last is the one recorded.
 */
export async function runOne(
  job: World,
  host: LogicHost,
  item: LogicRequest,
  index: number,
  control: Control,
  turns = 1,
): Promise<RequestRun> {
  const lens: { control?: Control } = {}
  const world = createWorld(job, lens)
  for (let turn = 1; turn < turns; turn++) await runRequest(job, host, world, item, index)
  lens.control = control
  return runRequest(job, host, world, item, index, control)
}

export async function runLogic(job: LogicJob, host: LogicHost): Promise<RequestRun[]> {
  const world = createWorld(job)
  const runs: RequestRun[] = []
  // One after another, so a later request finds what an earlier one cached.
  for (const [index, request] of job.requests.entries()) {
    runs.push(await runRequest(job, host, world, request, index))
  }
  return runs
}
