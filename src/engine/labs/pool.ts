// The thread pool lab: many tasks, a few threads to do them, and a line for the rest.
// No threads are started. The lab plays them, and asks the code who runs.
import { z } from 'zod'
import { SimError } from '../logic/errors.ts'
import { defineLab, type LabFunction, type LabTest } from './types.ts'

export const WORKERS = 3
export const MAX_WAITING = 4

export interface PoolTask {
  id: number
  /** When it arrives, in milliseconds. */
  at: number
  /** How long a thread is busy with it. */
  ms: number
  /** Which part of the script it belongs to. */
  part: 'first' | 'busy' | 'over' | 'later'
}

const task = (id: number, at: number, ms: number, part: PoolTask['part']): PoolTask => ({
  id,
  at,
  ms,
  part,
})

/** Every task, in the order they arrive. Ids go up with time. */
export const tasks: readonly PoolTask[] = [
  task(1, 0, 300, 'first'),
  task(2, 10, 100, 'first'),
  task(3, 20, 200, 'first'),
  // The threads are all busy, so these four fill the line.
  ...[4, 5, 6, 7].map((id) => task(id, id * 10, 100, 'busy')),
  // No room left for these.
  task(8, 80, 100, 'over'),
  task(9, 90, 100, 'over'),
  // Long after, when all of it is done.
  task(10, 500, 100, 'later'),
  task(11, 510, 100, 'later'),
]

const eventSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('arrive'), at: z.number(), task: z.number(), said: z.string() }),
  z.object({
    kind: z.literal('finish'),
    at: z.number(),
    task: z.number(),
    next: z.number().nullable(),
  }),
])
export type PoolEvent = z.infer<typeof eventSchema>

const answersSchema = z.object({ log: z.array(eventSchema).min(tasks.length) })
export type PoolAnswers = z.infer<typeof answersSchema>

interface Pool {
  submit?: (task: number) => unknown
  finish?: (task: number) => unknown
}

/** What finish answered: a task's number, null for none, or -1 for something else. */
function nextTask(answer: unknown): number | null {
  if (answer === null || answer === undefined) return null
  return typeof answer === 'number' && Number.isFinite(answer) ? answer : -1
}

function ask(load: () => LabFunction): PoolAnswers {
  const pool = load()(WORKERS, MAX_WAITING) as Pool
  if (typeof pool?.submit !== 'function' || typeof pool.finish !== 'function') {
    throw new SimError('createPool must return an object with submit and finish.')
  }

  const log: PoolEvent[] = []
  /** The tasks being worked on, with when each will be done. */
  const running = new Map<number, number>()
  const waiting = new Set<number>()
  let arrived = 0

  while (arrived < tasks.length || running.size > 0) {
    let soonest: [number, number] | undefined
    for (const item of running) if (!soonest || item[1] < soonest[1]) soonest = item
    const coming = tasks[arrived]

    if (soonest && (!coming || soonest[1] <= coming.at)) {
      const [done, at] = soonest
      running.delete(done)
      const next = nextTask(pool.finish(done))
      // Only a task that was told to wait can be started.
      if (next !== null && waiting.delete(next)) running.set(next, at + tasks[next - 1]!.ms)
      log.push({ kind: 'finish', at, task: done, next })
    } else {
      const { id, at, ms } = coming!
      const said = String(pool.submit(id)).slice(0, 20)
      if (said === 'run') running.set(id, at + ms)
      else if (said === 'wait') waiting.add(id)
      log.push({ kind: 'arrive', at, task: id, said })
      arrived++
    }
  }
  return { log }
}

export interface PoolRun {
  /** What each task was told as it arrived. */
  told: Map<number, string>
  /** When each task that ran was started. */
  started: Map<number, number>
  /** The most that ran at the same time. */
  most: number
  /** The tasks told to wait, and those given a thread from the line, in order. */
  waited: number[]
  served: number[]
  /** Times a thread came free while tasks waited, and got none of them. */
  idle: number
}

/** Works out from the log who ran and who waited. */
export function replay(log: PoolEvent[]): PoolRun {
  const told = new Map<number, string>()
  const started = new Map<number, number>()
  const running = new Set<number>()
  const line = new Set<number>()
  const waited: number[] = []
  const served: number[] = []
  let most = 0
  let idle = 0

  const start = (id: number, at: number) => {
    running.add(id)
    started.set(id, at)
    most = Math.max(most, running.size)
  }

  for (const event of log) {
    if (event.kind === 'arrive') {
      told.set(event.task, event.said)
      if (event.said === 'run') start(event.task, event.at)
      if (event.said === 'wait') {
        line.add(event.task)
        waited.push(event.task)
      }
    } else {
      running.delete(event.task)
      if (event.next !== null && line.delete(event.next)) {
        served.push(event.next)
        start(event.next, event.at)
      } else if (line.size > 0 && running.size < WORKERS) {
        idle++
      }
    }
  }
  return { told, started, most, waited, served, idle }
}

function judge({ log }: PoolAnswers): LabTest[] {
  const { told, most, waited, served, idle } = replay(log)
  const answered = (parts: PoolTask['part'][], said: string) => {
    const asked = tasks.filter((item) => parts.includes(item.part))
    return { asked: asked.length, ok: asked.filter((item) => told.get(item.id) === said).length }
  }
  const free = answered(['first', 'later'], 'run')
  const busy = answered(['busy'], 'wait')
  const over = answered(['over'], 'reject')
  const inOrder = served.every((id, i) => i === 0 || id > served[i - 1]!)

  return [
    {
      name: 'Starts a task at once when a thread is free',
      passed: free.ok === free.asked,
      detail: `Of the ${free.asked} tasks that found a thread free, ${free.ok} started at once.`,
    },
    {
      name: `Never runs more than ${WORKERS} at once`,
      passed: most <= WORKERS,
      detail: `At most ${most} ran at the same time.`,
    },
    {
      name: 'Makes a task wait when every thread is busy',
      passed: busy.ok === busy.asked,
      detail: `${busy.asked} came while the threads were busy, and ${busy.ok} were told to wait.`,
    },
    {
      name: 'Turns a task away when the line is full',
      passed: over.ok === over.asked,
      detail: `${over.asked} more came with ${MAX_WAITING} waiting, and ${over.ok} were refused.`,
    },
    {
      name: 'Gives a thread its next task as soon as it is free',
      passed: waited.length > 0 && idle === 0 && served.length === waited.length,
      detail: !waited.length
        ? 'No task had to wait, so there was no line to work through.'
        : `${served.length} of the ${waited.length} waiting tasks got a thread. ` +
          `A thread was left with nothing to do ${idle} ${idle === 1 ? 'time' : 'times'}.`,
    },
    {
      name: 'Serves the line in the order it formed',
      passed: served.length > 1 && inOrder,
      detail:
        served.length > 1
          ? `Waiting tasks got a thread in the order ${served.join(', ')}.`
          : 'Too few waiting tasks got a thread to tell.',
    },
  ]
}

/** The cores of the machine in the table of pool sizes. */
export const CORES = 4

/**
 * Tasks a second that a pool can finish, when each needs cpuMs of a core and
 * then waits waitMs. A simple model: what extra threads cost is left out.
 */
export const tasksPerSecond = (threads: number, cpuMs: number, waitMs: number) =>
  Math.min((threads * 1000) / (cpuMs + waitMs), (CORES * 1000) / cpuMs)

export const poolLab = defineLab({ entry: 'createPool', ask, schema: answersSchema, judge })
