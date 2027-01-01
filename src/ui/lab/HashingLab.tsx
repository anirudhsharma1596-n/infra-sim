import { useEffect } from 'react'
import { countsOf, keys, MIN_SERVERS, SERVER_NAMES } from '../../engine/labs/hashing.ts'
import { useLabStore } from '../../store/labStore.ts'
import { button } from '../dock/styles.ts'
import { PlainEditor } from '../editor/PlainEditor.tsx'
import { KeyRing } from './KeyRing.tsx'

const saveLabels = { saved: 'Saved', saving: 'Saving…', off: 'Not saved' }
const count = (value: number) => value.toLocaleString('en-US')

/** Where the keys went, for the number of servers on screen. */
function Spread() {
  const last = useLabStore((state) => state.last)
  const size = useLabStore((state) => state.servers)
  const previous = useLabStore((state) => state.previous)
  const resize = useLabStore((state) => state.resize)

  if (last?.kind !== 'judged') {
    return <p className="text-muted">Run your code to see where the keys go.</p>
  }

  const servers = SERVER_NAMES.slice(0, size)
  const owners = last.answers.bySize[size]!
  const moved =
    previous === null ? null : last.answers.bySize[previous]!.map((owner, i) => owner !== owners[i])
  const counts = countsOf(owners, servers)
  const share = keys.length / size
  const widest = Math.max(...counts, share)
  const lost = keys.length - counts.reduce((sum, n) => sum + n, 0)

  return (
    <>
      <KeyRing servers={servers} owners={owners} moved={moved} />
      <p className="text-xs text-muted">
        Each ring is one server, and each mark on it is a key that server holds.
        {moved && ' The outer ring marks the keys that just moved.'}
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={button}
          disabled={size >= SERVER_NAMES.length}
          onClick={() => resize(1)}
        >
          Add a server
        </button>
        <button
          type="button"
          className={button}
          disabled={size <= MIN_SERVERS}
          onClick={() => resize(-1)}
        >
          Remove a server
        </button>
        <p className="basis-full" data-testid="moved" aria-live="polite">
          {moved
            ? `Going from ${previous} to ${size} servers moved ${count(moved.filter(Boolean).length)} of ${count(keys.length)} keys.`
            : `${size} servers hold ${count(keys.length)} keys.`}
        </p>
      </div>

      <div>
        <h3 className="mb-1 text-xs font-semibold tracking-wide text-muted uppercase">
          Keys on each server
        </h3>
        <ul className="flex flex-col gap-0.5">
          {servers.map((server, i) => (
            <li key={server} className="flex items-center gap-2" data-testid="load">
              <span className="w-4 font-semibold">{server}</span>
              <span className="relative h-3 flex-1" aria-hidden="true">
                <span
                  className="block h-full rounded-r"
                  style={{
                    width: `${(counts[i]! / widest) * 100}%`,
                    background: `var(--series-${i + 1})`,
                  }}
                />
                <span
                  className="absolute -inset-y-0.5 border-l-2 border-ink"
                  style={{ left: `${(share / widest) * 100}%` }}
                />
              </span>
              <span className="w-10 text-right tabular-nums">{count(counts[i]!)}</span>
            </li>
          ))}
        </ul>
        <p className="mt-1 text-xs text-muted">
          The line marks an even share, {count(Math.round(share))} keys.
          {lost > 0 && ` ${count(lost)} keys went to no server.`}
        </p>
      </div>
    </>
  )
}

function Results() {
  const last = useLabStore((state) => state.last)
  const code = useLabStore((state) => state.code)
  const running = useLabStore((state) => state.running)

  return (
    <div
      aria-live="polite"
      data-testid="lab-results"
      className="relative max-h-1/2 shrink-0 overflow-y-auto border-t border-line p-3 text-sm"
    >
      {running && <p>Running…</p>}
      {!running && !last && <p className="text-muted">Run your code to test it.</p>}
      {!running && last && last.code !== code && (
        <p className="mb-2 text-warn">⚠ Your code has changed since this run.</p>
      )}
      {!running && last?.kind === 'error' && (
        <p className="text-fail">
          ✗ {last.error.line ? `Line ${last.error.line}: ` : ''}
          {last.error.message}
        </p>
      )}
      {!running && last?.kind === 'stopped' && <p className="text-fail">✗ {last.why}</p>}
      {!running && last?.kind === 'judged' && (
        <>
          <p className="mb-2 font-semibold">
            {last.tests.filter((test) => test.passed).length} of {last.tests.length} tests pass
          </p>
          <ul className="flex flex-col gap-2">
            {last.tests.map((test) => (
              <li key={test.name} data-testid="lab-test">
                <span className={test.passed ? 'text-pass' : 'text-fail'}>
                  {test.passed ? '✓ Passes' : '✗ Fails'}
                </span>{' '}
                <strong>{test.name}</strong>
                <p className="text-muted">{test.detail}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

export function HashingLab() {
  const code = useLabStore((state) => state.code)
  const saveState = useLabStore((state) => state.saveState)
  const running = useLabStore((state) => state.running)
  const { load, setCode, run } = useLabStore.getState()

  useEffect(() => {
    void load()
  }, [load])

  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
      <section
        aria-labelledby="lab-title"
        className="relative flex shrink-0 flex-col gap-3 p-4 text-sm lg:w-1/2 lg:overflow-y-auto"
      >
        <h2 id="lab-title" className="text-lg font-semibold">
          Consistent hashing
        </h2>
        <p>Which server should hold each key? Here are {count(keys.length)} keys to share out.</p>
        <p>
          Taking the remainder of a hash spreads them evenly. But change the number of servers and
          almost every key gets a new home, so every cache starts cold.
        </p>
        <p>
          A hash ring avoids that. Servers sit at points round a circle, and a key belongs to the
          next point clockwise. Several points for each server even out the load.
        </p>
        <p className="font-semibold">Your task: write shardFor so that all five tests pass.</p>
        <Spread />
      </section>

      <section
        aria-label="Your code"
        className="flex shrink-0 flex-col border-t border-line bg-surface lg:w-1/2 lg:shrink lg:border-t-0 lg:border-l"
      >
        <div className="flex items-center gap-3 border-b border-line px-3 py-2 text-sm">
          <code>shardFor(key, servers)</code>
          <span role="status" className="ml-auto text-xs text-muted">
            {saveState === 'off'
              ? 'Not saved: this browser won’t store data'
              : saveLabels[saveState]}
          </span>
          <button
            type="button"
            className={`${button} border-ink font-semibold`}
            disabled={running || code === null}
            onClick={() => void run()}
          >
            ▶ Run
          </button>
        </div>
        <div className="h-72 lg:h-auto lg:min-h-0 lg:flex-1">
          {code !== null && (
            <PlainEditor label="Code for shardFor" value={code} onChange={setCode} />
          )}
        </div>
        <Results />
      </section>
    </div>
  )
}
