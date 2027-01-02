// Finds every path a request can take, by running it again and again and
// choosing how things turn out: each cache lookup hits or misses, and each call
// is answered or turned away. Runs in the sandbox, as it runs the learner's code.
// It also counts the steps of each DSA component that the code calls.
import { isDatabase, sideOf } from '../../catalog/types.ts'
import { costOf } from '../../dsa/engine/cost.ts'
import { chargesOf } from '../logic/payment.ts'
import { runOne } from '../logic/run.ts'
import type { Call, CodeError, Control, LogicHost, RequestRun } from '../logic/types.ts'
import type {
  Decision,
  KeyGroup,
  LoadRequest,
  ProfileJob,
  RequestProfile,
  Side,
  Variant,
  Visit,
  Work,
} from './types.ts'

const MAX_PATHS = 128
/** Choices after this many in one request go the usual way, so retries end. */
const MAX_CHOICES = 16

/** One choice made during a run. `flipped` means a hit, or a call turned away. */
type Choice = { flipped: boolean } & (
  | { kind: 'call'; component: string; side: Side; key?: string; once?: boolean }
  | { kind: 'lookup'; store: string; holder: string; inMemory: boolean; key: string }
  | { kind: 'chance'; component: string; what: 'declined' | 'lost' | 'fails'; often?: number }
)

type Written = Map<string, { value: unknown; ttlSeconds: number | null }>

async function explore(
  job: ProfileJob,
  host: LogicHost,
  request: LoadRequest,
  sample: number,
  index: number,
  script: boolean[],
  written: Written,
) {
  const choices: Choice[] = []
  /** Written during this run, so finding it again is not a choice. */
  const own = new Map<string, unknown>()
  const decide = () => choices.length < MAX_CHOICES && (script[choices.length] ?? false)

  /** Answers that serve every call of their kind. */
  const settled = new Map<string, boolean>()

  const control: Control = {
    rejects(component, side, key, once) {
      const before = once ? settled.get(component) : undefined
      if (before !== undefined) return before
      const flipped = decide()
      if (choices.length < MAX_CHOICES) {
        choices.push({
          kind: 'call',
          component,
          side,
          flipped,
          ...(key !== undefined && { key }),
          ...(once && { once }),
        })
      }
      if (once) settled.set(component, flipped)
      return flipped
    },
    happens(component, what, often) {
      const flipped = decide()
      if (choices.length < MAX_CHOICES) {
        choices.push({
          kind: 'chance',
          component,
          what,
          flipped,
          ...(often !== undefined && { often }),
        })
      }
      return flipped
    },
    lookup(holder, key, inMemory) {
      const store = `${holder}|${inMemory ? 'memory' : 'cache'}|${key}`
      if (own.has(store)) return { value: own.get(store) }
      const flipped = decide() && written.has(store)
      if (choices.length < MAX_CHOICES) {
        choices.push({ kind: 'lookup', store, holder, inMemory, key, flipped })
      }
      return flipped ? { value: written.get(store)!.value } : undefined
    },
    wrote(holder, key, inMemory, value, ttlSeconds) {
      const store = `${holder}|${inMemory ? 'memory' : 'cache'}|${key}`
      own.set(store, value)
      // The first write is kept: it comes from the run where everything worked.
      if (!written.has(store)) written.set(store, { value, ttlSeconds })
    },
  }

  const item = { request: request.samples[sample]!, entry: request.entry, to: request.to }
  // A stream's events are numbered apart, so keys made from them differ too.
  const first = request.before?.[sample]
  const run = await runOne(job, host, item, index, control, request.turns, sample * 1000, first)
  return { run, choices }
}

/** What one call to each DSA component takes, by its box. */
type Measured = ReadonlyMap<string, Work>

/**
 * The DSA components run for a box while it makes these calls, directly or
 * through a circuit breaker, which is part of the same server.
 */
const ran = (calls: Call[]): string[] =>
  calls.flatMap((call) =>
    call.type === 'circuit-breaker'
      ? ran(call.calls)
      : call.type === 'algorithm' && call.status === 200
        ? [call.component]
        : [],
  )

/**
 * Whether what this call does was started before: a second try, after one that
 * got far enough to call something itself. One that failed before that leaves
 * nothing below to be done twice.
 */
const redoes = (call: Call, all: Call[]) =>
  !!call.repeat &&
  all.some(
    (other) => other !== call && other.component === call.component && other.calls.length > 0,
  )

/**
 * Calls that overlap in time were made together. `twins` are the same calls made
 * for another video or user, which shows whether a key depends on who asks.
 * `again` is set below a call that was a second try.
 */
function stages(calls: Call[], measured: Measured, twins: Call[] = [], again = false): Visit[][] {
  const twinOf = new Map(calls.map((call, i) => [call, twins[i]]))
  const result: Visit[][] = []
  let end = -Infinity
  // A DSA component is part of the server that calls it: no visit of its own.
  // What a person said no to never ran.
  const own = calls.filter((call) => call.type !== 'algorithm' && call.approval !== 'no')
  for (const call of own.sort((a, b) => a.startMs - b.startMs)) {
    if (call.startMs >= end) result.push([])
    const below = again || redoes(call, calls)
    result.at(-1)!.push(toVisit(call, measured, twinOf.get(call), again, below))
    end = Math.max(end, call.endMs)
  }
  return result
}

/** What a circuit breaker counts against whatever it calls. */
const isFailure = (status: number) => status >= 500 || status === 429

const consumerFailed = (call: Call) => call.status < 200 || call.status >= 300

/** Messages wait on these until a server takes them. */
const holds = (type: Call['type']) => type === 'queue' || type === 'stream'

const toVisit = (
  call: Call,
  measured: Measured,
  twin?: Call,
  /** This visit is a second try, or something one led to. */
  again = false,
  /** What it calls has been called for it before. */
  below = again,
): Visit => {
  // A breaker's calls count for the server it is in.
  const work =
    call.type === 'circuit-breaker' ? [] : ran(call.calls).flatMap((id) => measured.get(id) ?? [])
  return {
  ...(work.length > 0 && { work }),
  component: call.component,
  side: sideOf(call.type, call.op),
  rejected: call.rejected ?? false,
  stages: holds(call.type)
      ? // Each consumer says whether it managed, as what it didn't stays queued.
        call.calls.map((child, i) => [
          {
            ...toVisit(child, measured, twin?.calls[i], below),
            ...(consumerFailed(child) && { failed: true }),
          },
        ])
      : stages(call.calls, measured, twin?.calls, below),
  ...((isDatabase(call.type) || call.type === 'stream') &&
    call.key !== undefined &&
    twin?.component === call.component &&
    twin.key === call.key && { key: call.key }),
  ...(call.via && { via: call.via }),
  ...(call.blocked && { blocked: true }),
  ...(isFailure(call.status) && { error: true }),
  ...((again || call.repeat) && { repeat: true }),
  ...(call.after && { after: true }),
  ...(call.timedOut && { timedOut: true }),
  ...(holds(call.type) && { later: true }),
  ...(call.type === 'notifications' && { push: true }),
  ...(call.tokens !== undefined && { tokens: call.tokens }),
  ...(call.charge?.result === 'paid' && {
    took: true,
    ...(call.charge.again && { again: true }),
    ...(call.charge.key !== undefined && { keyed: true }),
  }),
  }
}

/** Counts the steps of each DSA component on as many values as its box says. */
function measure(job: ProfileJob, host: LogicHost) {
  const measured = new Map<string, Work>()
  const problems: CodeError[] = []
  const { loadBlock, lineOf } = host
  for (const { id, algorithm } of job.design.nodes) {
    const items = job.measure?.[id]
    if (!algorithm || !items || !loadBlock) continue
    host.onEnter?.(0, id)
    const dsa = { load: loadBlock, lineOf }
    const { steps, over, problem } = costOf(algorithm, dsa, items, job.seed)
    measured.set(id, { component: id, items, steps: problem ? 0 : steps, ...(over && { over }) })
    if (problem) {
      const on = `On ${items.toLocaleString('en-US')} items it failed.`
      problems.push({ component: id, message: `${on} ${problem}`, line: null })
    }
  }
  return { measured, problems }
}

/** A redirect is an answer too, and so is passing on that a card was declined. */
const succeeded = ({ response, trace }: RequestRun) =>
  response !== null &&
  ((response.status >= 200 && response.status < 400) ||
    (response.status === 402 && chargesOf({ trace }).some((item) => item.result !== 'paid')))

async function profileRequest(
  job: ProfileJob,
  host: LogicHost,
  request: LoadRequest,
  index: number,
  measured: Measured,
): Promise<RequestProfile> {
  const written: Written = new Map()
  const sockets = new Set(
    job.design.nodes.filter((node) => node.type === 'websocket').map((node) => node.id),
  )
  const variants: Variant[] = []
  const groups = new Map<string, { group: KeyGroup; store: string }>()
  const queue: boolean[][] = [[]]
  /** Hits that can't happen until something writes the key. */
  let waiting: { store: string; script: boolean[] }[] = []
  let error: CodeError | null = null

  while (queue.length > 0 && variants.length < MAX_PATHS) {
    const script = queue.shift()!
    // Two runs that differ only in the video or user show which keys depend on it.
    const first = await explore(job, host, request, 0, index, script, written)
    const second = await explore(job, host, request, 1, index, script, written)
    const { run, choices } = first

    const decisions = choices.map((choice, i): Decision => {
      if (choice.kind === 'call') {
        const { component, side, flipped, key } = choice
        const twin = second.choices[i]
        const shared = key !== undefined && twin?.kind === 'call' && twin.key === key
        return { kind: 'call', component, side, ok: !flipped, ...(shared && { key }) }
      }
      if (choice.kind === 'chance') {
        const { component, what, flipped, often } = choice
        const known = often !== undefined && { often }
        return { kind: 'chance', component, what, happened: flipped, ...known }
      }
      const other = second.choices[i]
      const perItem = other?.kind === 'lookup' && other.store !== choice.store
      const id = perItem ? `${request.name}|${choice.store}` : choice.store
      if (!groups.has(id)) {
        const { holder, inMemory, key } = choice
        const items = perItem ? request.varies : null
        groups.set(id, {
          store: choice.store,
          group: { id, holder, inMemory, key, items, ttlSeconds: null, filled: false },
        })
      }
      return { kind: 'lookup', group: id, hit: choice.flipped }
    })
    // A message that couldn't be sent to a user is a failure, whatever the code
    // answers.
    const unsent = choices.some(
      (item) => item.kind === 'call' && item.once && item.flipped && sockets.has(item.component),
    )
    const ok = succeeded(run) && !unsent
    variants.push({ decisions, root: toVisit(run.trace, measured, second.run.trace), ok })

    // Mistakes met only because something went wrong outside the code are just failures.
    if (!choices.some((choice) => choice.kind !== 'lookup' && choice.flipped)) error ??= run.error

    for (let i = script.length; i < choices.length; i++) {
      const choice = choices[i]!
      const flipped = [...choices.slice(0, i).map((made) => made.flipped), true]
      if (choice.kind === 'lookup') waiting.push({ store: choice.store, script: flipped })
      else queue.push(flipped)
    }
    queue.push(...waiting.filter((item) => written.has(item.store)).map((item) => item.script))
    waiting = waiting.filter((item) => !written.has(item.store))
  }

  return {
    name: request.name,
    variants,
    groups: [...groups.values()].map(({ group, store }) => ({
      ...group,
      ttlSeconds: written.get(store)?.ttlSeconds ?? null,
      filled: written.has(store),
    })),
    error,
  }
}

/** Whether any path runs this DSA component. */
const runs = (visit: Visit, id: string): boolean =>
  !!visit.work?.some((item) => item.component === id) ||
  visit.stages.some((stage) => stage.some((child) => runs(child, id)))

export async function runProfile(job: ProfileJob, host: LogicHost): Promise<RequestProfile[]> {
  const { measured, problems } = measure(job, host)
  const profiles: RequestProfile[] = []
  for (const [index, request] of job.requests.entries()) {
    const profile = await profileRequest(job, host, request, index, measured)
    profile.error ??=
      problems.find(({ component }) =>
        profile.variants.some((variant) => runs(variant.root, component)),
      ) ?? null
    profiles.push(profile)
  }
  return profiles
}
