import {
  CORES,
  MAX_WAITING,
  replay,
  tasks,
  tasksPerSecond,
  WORKERS,
  type PoolAnswers,
} from '../../engine/labs/pool.ts'
import { useAnswers } from '../../store/labStore.ts'
import { FunctionName, LabFrame } from './LabFrame.tsx'
import { Heading } from './parts.tsx'

const cell = 'border-b border-line px-2 py-1'

interface Stretch {
  id: number
  from: number
  to: number
}

/** One row for each thread that was needed at the same time. */
function threadsOf(started: Map<number, number>): Stretch[][] {
  const rows: Stretch[][] = []
  const inOrder = [...started].sort((a, b) => a[1] - b[1] || a[0] - b[0])
  for (const [id, from] of inOrder) {
    const stretch = { id, from, to: from + tasks[id - 1]!.ms }
    const free = rows.find((row) => row.at(-1)!.to <= from)
    if (free) free.push(stretch)
    else rows.push([stretch])
  }
  return rows
}

function Timeline({ rows }: { rows: Stretch[][] }) {
  const end = Math.max(1, ...rows.flat().map((stretch) => stretch.to))
  const along = (ms: number) => `${(ms / end) * 100}%`

  return (
    <ul className="flex flex-col gap-1">
      {rows.map((row, i) => (
        <li key={i} className="flex items-center gap-2" data-testid="thread">
          <span className={`w-28 shrink-0 ${i < WORKERS ? '' : 'font-semibold text-fail'}`}>
            {i < WORKERS ? `Thread ${i + 1}` : `Thread ${i + 1}, extra`}
          </span>
          <span className="sr-only">tasks {row.map((stretch) => stretch.id).join(', ')}</span>
          <span className="relative h-6 flex-1" aria-hidden="true">
            {row.map((stretch) => (
              <span
                key={stretch.id}
                className="absolute inset-y-0 overflow-hidden rounded-sm border border-muted text-center text-xs leading-6"
                style={{
                  left: along(stretch.from),
                  width: along(stretch.to - stretch.from),
                  background: 'color-mix(in srgb, var(--series-1) 35%, transparent)',
                }}
              >
                {stretch.id}
              </span>
            ))}
          </span>
        </li>
      ))}
    </ul>
  )
}

function Picture() {
  const answers = useAnswers<PoolAnswers>('thread-pool')
  if (!answers) return <p className="text-muted">Run your code to see who does what.</p>
  const { told, started, waited } = replay(answers.log)
  const refused = [...told].filter(([, said]) => said === 'reject').map(([id]) => id)

  return (
    <div className="flex flex-col gap-1">
      <Heading>Who works on which task, over time</Heading>
      <Timeline rows={threadsOf(started)} />
      <p data-testid="line">
        Waited: {waited.join(', ') || 'none'}. Refused: {refused.join(', ') || 'none'}.
      </p>
    </div>
  )
}

const works = [
  { title: 'Work that computes', note: '100 ms on a core', cpuMs: 100, waitMs: 0 },
  { title: 'Work that waits', note: '10 ms on a core, 90 ms waiting', cpuMs: 10, waitMs: 90 },
]
const sizes = [4, 8, 16, 64]

function Sizes() {
  return (
    <div className="flex flex-col gap-1">
      <Heading>How big should a pool be?</Heading>
      <table className="w-full text-left tabular-nums">
        <caption className="text-left text-muted">
          Tasks finished a second on a machine with {CORES} cores
        </caption>
        <thead>
          <tr>
            <th scope="col" className={cell}>
              Threads
            </th>
            {works.map((work) => (
              <th key={work.title} scope="col" className={cell}>
                {work.title}
                <span className="block text-xs font-normal text-muted">{work.note}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sizes.map((size) => (
            <tr key={size}>
              <th scope="row" className={`${cell} font-medium`}>
                {size}
              </th>
              {works.map((work) => (
                <td key={work.title} className={cell}>
                  {tasksPerSecond(size, work.cpuMs, work.waitMs)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-muted">
        A simple model. It leaves out what extra threads cost: memory, and time to switch between
        them.
      </p>
    </div>
  )
}

export function PoolLab() {
  return (
    <LabFrame id="thread-pool" title="Thread pool" signature="createPool(workers, maxWaiting)">
      <p>
        A server can’t start a new thread for every request: each one takes memory, and a machine
        has only a few cores to run them. A pool keeps a few threads, and each does one task at a
        time.
      </p>
      <p>
        A task that finds every thread busy waits in a line. A line with no end only hides the
        problem, so it has a limit, and what doesn’t fit is refused at once.
      </p>
      <p>
        Here the pool has {WORKERS} threads and room for {MAX_WAITING} to wait. No real threads are
        started: the lab tells your code when tasks arrive and finish, and your code decides who
        runs.
      </p>
      <p className="font-semibold">
        Your task: write <FunctionName>createPool</FunctionName> so that all six tests pass.
      </p>
      <Picture />
      <Sizes />
      <div className="flex flex-col gap-1">
        <Heading>What about goroutines?</Heading>
        <p>
          Go starts a goroutine for each task, because goroutines are far cheaper than threads. A
          Go program still limits how many work at the same time, often with a channel or a fixed
          set of worker goroutines. That is the same idea as this pool. Go can’t be run here.
        </p>
      </div>
    </LabFrame>
  )
}
