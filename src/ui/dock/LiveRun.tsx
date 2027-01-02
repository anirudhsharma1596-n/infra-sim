// A load run as it plays: what it is doing now, what can be changed, and the
// charts up to this second. Nothing from later seconds is shown.
import {
  IconPlayerPauseFilled,
  IconPlayerPlayFilled,
  IconPlayerStopFilled,
} from '@tabler/icons-react'
import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { networkOf } from '../../catalog/setup.ts'
import { displayName } from '../../engine/design.ts'
import { soFar } from '../../engine/load/soFar.ts'
import { MAX_RPS, type Failure } from '../../engine/project.ts'
import { useDesignStore } from '../../store/designStore.ts'
import { SPEEDS, useLoadStore, type LiveRun as Run, type Speed } from '../../store/loadStore.ts'
import { danger, good, live as liveButton } from '../buttons.ts'
import { count, percent, time } from '../format.ts'
import { LoadPayments } from './Charges.tsx'
import { LoadCharts } from './LoadCharts.tsx'
import { LoadTries } from './Tries.tsx'
import { Verdict } from './Verdict.tsx'

const heading = 'text-xs font-semibold tracking-wide text-muted uppercase'
const cell = 'border-b border-line px-2 py-1'
/** How long a queue's oldest message has waited before it is worth saying. */
const PILING_S = 5

export function LiveRun({ live }: { live: Run }) {
  const second = useLoadStore((state) => state.second)
  const playing = useLoadStore((state) => state.playing)
  const { togglePlay, stopLive, setSpeed, breakNow } = useLoadStore.getState()
  const project = useDesignStore((state) => state.project)
  // Charts may lag a little behind the canvas rather than slow it down.
  const seen = useDeferredValue(second)
  const view = useMemo(() => soFar(live.result, seen), [live.result, seen])

  const tick = live.result.ticks[second]!
  const types = Object.entries(tick.types ?? {})
  const label = (name: string) =>
    live.input.requests.find((request) => request.name === name)?.label ?? name
  const missed = types.filter(([, type]) => !type.meets).map(([name]) => label(name))
  const piled = Object.entries(tick.nodes)
    .filter(([, node]) => (node.oldestS ?? 0) >= PILING_S)
    .map(([id]) => id)
  const twice = (tick.payments?.twice ?? 0) >= 0.5
  const status = missed.length
    ? `✗ Right now ${missed.join(' and ')} miss${missed.length > 1 ? '' : 'es'} the target`
    : piled.length
      ? `▲ Requests meet their targets, but work is piling up in ${piled.join(' and ')}`
      : twice
        ? '▲ Requests meet their targets, but customers are being charged twice'
        : '✓ Every request is meeting its target right now'

  const zones = ['a', 'b', 'c'].slice(0, networkOf(project)?.zones ?? 3)
  const active = (failure: Failure) => failure.atS + failure.forS > second + 1
  const waiting = [...live.failures, ...live.changes].some((item) => item.atS > second)

  return (
    <div className="flex flex-col gap-3" data-testid="live-run">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex gap-2">
          <button type="button" className={liveButton} onClick={togglePlay}>
            {playing ? (
              <IconPlayerPauseFilled size={14} aria-hidden="true" />
            ) : (
              <IconPlayerPlayFilled size={14} aria-hidden="true" />
            )}
            {playing ? 'Pause' : 'Resume'}
          </button>
          <button type="button" className={danger} onClick={() => void stopLive()}>
            <IconPlayerStopFilled size={14} aria-hidden="true" />
            Stop
          </button>
        </div>
        <span className="font-semibold tabular-nums">
          Second {second} of {live.result.ticks.length}
        </span>
        <label className="flex items-center gap-1.5">
          Speed
          <select
            className="rounded-md border border-line bg-surface px-2 py-1 text-ink"
            value={live.speed}
            onChange={(event) => setSpeed(Number(event.target.value) as Speed)}
          >
            {SPEEDS.map((speed) => (
              <option key={speed} value={speed}>
                {speed}×
              </option>
            ))}
          </select>
        </label>
        <TrafficSlider live={live} offered={tick.offered} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {zones.map((zone) => (
          <button
            key={zone}
            type="button"
            className={danger}
            disabled={live.failures.some(
              (failure) =>
                failure.kind === 'lose-zone' && failure.target === zone && active(failure),
            )}
            onClick={() => breakNow('lose-zone', zone)}
          >
            Lose zone {zone}
          </button>
        ))}
        <p className="text-xs text-muted">
          Select a box on the canvas to add servers or break it. A change counts from the next
          second.
        </p>
      </div>

      {!playing && waiting && <p className="font-medium">Press Resume to see your change.</p>}
      <Broken live={live} second={second} />

      <Verdict tone={missed.length ? 'fail' : piled.length || twice ? 'warn' : 'pass'}>
        {status}
      </Verdict>
      <div className="w-full overflow-x-auto">
        <table className="w-full text-left tabular-nums" data-testid="right-now">
          <caption className="sr-only">Each kind of request in this second</caption>
          <thead className="text-xs text-muted">
            <tr>
              {['Request', 'p99 now', 'p99 target', 'Errors now', 'Result'].map((title) => (
                <th key={title} scope="col" className={cell}>
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {types.map(([name, type]) => (
              <tr key={name}>
                <th scope="row" className={`${cell} font-medium`}>
                  {label(name)}
                </th>
                <td className={cell}>{time(type.p99Ms)}</td>
                <td className={cell}>
                  under {time(live.input.requests.find((item) => item.name === name)!.p99Ms)}
                </td>
                <td className={cell}>{percent(type.errorRate)}</td>
                <td className={`${cell} font-semibold ${type.meets ? 'text-pass' : 'text-fail'}`}>
                  {type.meets ? '✓ Meets' : '✗ Misses'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <LoadPayments ticks={view.ticks} />
      <LoadTries ticks={view.ticks} now />

      {view.events.length > 0 && (
        <section aria-label="What happened">
          <h4 className={heading}>What happened, newest first</h4>
          <ol className="flex flex-col gap-0.5" data-testid="events">
            {view.events
              .slice(-6)
              .reverse()
              .map((event) => (
                <li key={`${event.second} ${event.text}`}>
                  <span className="text-muted tabular-nums">Second {event.second}:</span>{' '}
                  {event.text}
                </li>
              ))}
          </ol>
        </section>
      )}
      {view.ticks.length > 1 && <LoadCharts result={view} />}
    </div>
  )
}

/** The traffic the learner can turn up and down. */
function TrafficSlider({ live, offered }: { live: Run; offered: number }) {
  /** Where the slider is before it has been let go of for a moment. */
  const [draft, setDraft] = useState<number | null>(null)
  useEffect(() => {
    if (draft === null) return
    const timer = setTimeout(() => {
      useLoadStore.getState().change({ kind: 'traffic', rps: draft })
      setDraft(null)
    }, 250)
    return () => clearTimeout(timer)
  }, [draft])

  const set = live.changes.findLast((change) => change.kind === 'traffic')
  const value = Math.round(draft ?? (set?.kind === 'traffic' ? set.rps : offered))
  const max = Math.min(MAX_RPS, Math.max(100, live.traffic.rps * 4))

  return (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <label className="flex min-w-0 flex-1 items-center gap-2">
        Traffic
        <input
          type="range"
          className="min-w-24 flex-1"
          min={0}
          max={max}
          step={Math.max(1, Math.round(max / 200))}
          value={value}
          onChange={(event) => setDraft(Math.max(1, Number(event.target.value)))}
        />
      </label>
      <output className="min-w-24 tabular-nums">{count(value)} requests/s</output>
    </div>
  )
}

/** What the learner has broken and not yet put right. */
function Broken({ live, second }: { live: Run; second: number }) {
  const nodes = useDesignStore((state) => state.project.nodes)
  const name = (id: string) => {
    const node = nodes.find((other) => other.id === id)
    return node ? displayName(node) : id
  }
  const describe = ({ kind, target }: Failure) =>
    ({
      'kill-server': `Killed a server in ${name(target)}`,
      'lose-zone': `Zone ${target} is lost`,
      'slow-server': `One server in ${name(target)} is slow`,
      slow: `${name(target)} is slow`,
      'empty-cache': `Emptied ${name(target)}`,
      'ai-down': `${name(target)} is down`,
    })[kind]

  // An emptied cache fills again by itself, so there is nothing to put right.
  const broken = live.failures
    .map((failure, index) => ({ failure, index }))
    .filter(({ failure }) => failure.kind !== 'empty-cache')
    .filter(({ failure }) => failure.atS + failure.forS > second + 1)
  if (!broken.length) return null

  return (
    <ul className="flex flex-col items-start gap-1" data-testid="broken">
      {broken.map(({ failure, index }) => (
        <li key={index} className="flex items-center gap-2">
          <span>
            <span aria-hidden="true">⚠ </span>
            {describe(failure)}
          </span>
          <button
            type="button"
            className={good}
            aria-label={`Fix: ${describe(failure)}`}
            onClick={() => useLoadStore.getState().fix(index)}
          >
            Fix
          </button>
        </li>
      ))}
    </ul>
  )
}
