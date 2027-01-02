// Finds every path a request can take, by running it again and again and
// choosing how things turn out: each cache lookup hits or misses, and each call
// is answered or turned away. Runs in the sandbox, as it runs the learner's code.
import { isDatabase, sideOf } from '../../catalog/types.ts'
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
} from './types.ts'

const MAX_PATHS = 128
/** Choices after this many in one request go the usual way, so retries end. */
const MAX_CHOICES = 16

/** One choice made during a run. `flipped` means a hit, or a call turned away. */
type Choice = { flipped: boolean } & (
  | { kind: 'call'; component: string; side: Side; key?: string; once?: boolean }
  | { kind: 'lookup'; store: string; holder: string; inMemory: boolean; key: string }
  | { kind: 'chance'; component: string; what: 'declined' | 'lost' }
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
    happens(component, what) {
      const flipped = decide()
      if (choices.length < MAX_CHOICES) {
        choices.push({ kind: 'chance', component, what, flipped })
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

/**
 * Calls that overlap in time were made together. `twins` are the same calls made
 * for another video or user, which shows whether a key depends on who asks.
 * `again` is set below a call that was a second try.
 */
function stages(calls: Call[], twins: Call[] = [], again = false): Visit[][] {
  const twinOf = new Map(calls.map((call, i) => [call, twins[i]]))
  const result: Visit[][] = []
  let end = -Infinity
  for (const call of [...calls].sort((a, b) => a.startMs - b.startMs)) {
    if (call.startMs >= end) result.push([])
    result.at(-1)!.push(toVisit(call, twinOf.get(call), again))
    end = Math.max(end, call.endMs)
  }
  return result
}

/** What a circuit breaker counts against whatever it calls. */
const isFailure = (status: number) => status >= 500 || status === 429

const consumerFailed = (call: Call) => call.status < 200 || call.status >= 300

/** Messages wait on these until a server takes them. */
const holds = (type: Call['type']) => type === 'queue' || type === 'stream'

const toVisit = (call: Call, twin?: Call, again = false): Visit => ({
  component: call.component,
  side: sideOf(call.type, call.op),
  rejected: call.rejected ?? false,
  stages: holds(call.type)
      ? // Each consumer says whether it managed, as what it didn't stays queued.
        call.calls.map((child, i) => [
          {
            ...toVisit(child, twin?.calls[i], again || call.repeat),
            ...(consumerFailed(child) && { failed: true }),
          },
        ])
      : stages(call.calls, twin?.calls, again || call.repeat),
  ...((isDatabase(call.type) || call.type === 'stream') &&
    call.key !== undefined &&
    twin?.component === call.component &&
    twin.key === call.key && { key: call.key }),
  ...(call.via && { via: call.via }),
  ...(call.blocked && { blocked: true }),
  ...(isFailure(call.status) && { error: true }),
  ...((again || call.repeat) && { repeat: true }),
  ...(holds(call.type) && { later: true }),
  ...(call.type === 'notifications' && { push: true }),
  ...(call.tokens !== undefined && { tokens: call.tokens }),
  ...(call.charge?.result === 'paid' && {
    took: true,
    ...(call.charge.again && { again: true }),
    ...(call.charge.key !== undefined && { keyed: true }),
  }),
})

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
        const { component, what, flipped } = choice
        return { kind: 'chance', component, what, happened: flipped }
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
    variants.push({ decisions, root: toVisit(run.trace, second.run.trace), ok })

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

export async function runProfile(job: ProfileJob, host: LogicHost): Promise<RequestProfile[]> {
  const profiles: RequestProfile[] = []
  for (const [index, request] of job.requests.entries()) {
    profiles.push(await profileRequest(job, host, request, index))
  }
  return profiles
}
