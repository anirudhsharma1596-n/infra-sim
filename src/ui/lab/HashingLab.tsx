import { countsOf, keys, MIN_SERVERS, SERVER_NAMES, type ShardAnswers } from '../../engine/labs/hashing.ts'
import { useAnswers, useLabStore } from '../../store/labStore.ts'
import { button, good } from '../buttons.ts'
import { KeyRing } from './KeyRing.tsx'
import { FunctionName, LabFrame } from './LabFrame.tsx'
import { Heading } from './parts.tsx'

const count = (value: number) => value.toLocaleString('en-US')

/** Where the keys went, for the number of servers on screen. */
function Spread() {
  const answers = useAnswers<ShardAnswers>('consistent-hashing')
  const size = useLabStore((state) => state.servers)
  const previous = useLabStore((state) => state.previous)
  const resize = useLabStore((state) => state.resize)

  if (!answers) {
    return <p className="text-muted">Run your code to see where the keys go.</p>
  }

  const servers = SERVER_NAMES.slice(0, size)
  const owners = answers.bySize[size]!
  const moved =
    previous === null ? null : answers.bySize[previous]!.map((owner, i) => owner !== owners[i])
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
          className={good}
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
        <Heading>Keys on each server</Heading>
        <ul className="mt-1 flex flex-col gap-0.5">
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

export function HashingLab() {
  return (
    <LabFrame id="consistent-hashing" title="Consistent hashing" signature="shardFor(key, servers)">
      <p>Which server should hold each key? Here are {count(keys.length)} keys to share out.</p>
      <p>
        Taking the remainder of a hash spreads them evenly. But change the number of servers and
        almost every key gets a new home, so every cache starts cold.
      </p>
      <p>
        A hash ring avoids that. Servers sit at points round a circle, and a key belongs to the next
        point clockwise. Several points for each server even out the load.
      </p>
      <p className="font-semibold">Your task: write <FunctionName>shardFor</FunctionName> so that all five tests pass.</p>
      <Spread />
    </LabFrame>
  )
}
