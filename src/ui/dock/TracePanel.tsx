// One request, move by move: what each component was sent and what it gave back.
import {
  IconChevronLeft,
  IconChevronRight,
  IconPlayerPauseFilled,
  IconPlayerPlayFilled,
} from '@tabler/icons-react'
import { useEffect, useRef } from 'react'
import { displayName } from '../../engine/design.ts'
import type { Move } from '../../engine/logic/types.ts'
import { scenarioOf } from '../../scenarios/index.ts'
import { useDesignStore } from '../../store/designStore.ts'
import { useRunStore } from '../../store/runStore.ts'
import { designSignature } from '../../store/signature.ts'
import { useTraceStore } from '../../store/traceStore.ts'
import { button, run as runButton } from '../buttons.ts'
import { cutNote, ends, readable, titleOf, unawaited, type Names } from '../moveWords.ts'

/** An answer that isn't a yes: a mistake, a refusal or a failure. */
const failed = (move: Move) => move.kind === 'answer' && (move.status ?? 0) >= 400

/** A move in one line. Both ways of a connection read with the caller first. */
function Line({ move, name }: { move: Move; name: Names }) {
  if (move.kind === 'person') {
    return (
      <span>
        A person says <strong>{move.data}</strong> to {name(move.to)}
        {move.data === 'no' && ', so it doesn’t run'}
      </span>
    )
  }
  if (unawaited(move)) {
    const first = name(move.from)
    return (
      <span>
        <span className="font-medium">{first} finishes</span> · {move.status}
      </span>
    )
  }
  const [caller, callee] = ends(move)
  const answer = move.kind === 'answer'
  return (
    <span>
      <span className="font-medium">
        {name(caller)} <span aria-hidden="true">{answer ? '←' : '→'}</span>{' '}
        <span className="sr-only">{answer ? 'gets an answer from ' : 'sends to '}</span>
        {name(callee)}
      </span>
      {answer && (
        <span className={failed(move) ? 'text-fail' : 'text-muted'}>
          {' '}
          · {failed(move) && <span aria-hidden="true">✗ </span>}
          {move.status}
        </span>
      )}
    </span>
  )
}

function Data({ label, data }: { label: string; data: string }) {
  return (
    <section aria-label={label} className="flex flex-col gap-1">
      <h4 className="font-medium">{label}</h4>
      <pre className="max-h-60 overflow-auto rounded-md border border-line bg-page p-2 font-mono text-xs whitespace-pre-wrap break-all">
        {readable(data)}
      </pre>
      {cutNote(data) && <p className="text-xs text-muted">{cutNote(data)}</p>}
    </section>
  )
}

/** Everything about the call a move belongs to: what was sent, and the answer. */
function Detail({ moves, move, name }: { moves: Move[]; move: Move; name: Names }) {
  if (move.kind === 'person') {
    return (
      <p>
        A person was asked before {name(move.to)} ran, and said {move.data}. How long a person takes
        isn’t modelled.
      </p>
    )
  }
  const same = moves.filter((other) => other.call !== undefined && other.call === move.call)
  const sent = same.find((other) => other.kind === 'send')
  const answer = same.find((other) => other.kind === 'answer')
  // Being told to wait answers no message of its own.
  const alone = move.call === undefined

  return (
    <>
      {sent && <Data label={titleOf(sent, name)} data={sent.data} />}
      {(answer ?? alone) && (
        <Data label={titleOf(answer ?? move, name)} data={(answer ?? move).data} />
      )}
    </>
  )
}

export function TracePanel() {
  const { results, ranSignature, running } = useRunStore()
  const project = useDesignStore((state) => state.project)
  const { request, at, playing, speed } = useTraceStore()
  const { follow, pick, play, pause, cycleSpeed } = useTraceStore.getState()
  const { tests } = scenarioOf(project)
  const blank = project.scenarioId === 'blank'
  const list = useRef<HTMLOListElement>(null)

  // Previous and Next may pick a move that is scrolled out of sight.
  useEffect(() => {
    list.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' })
  }, [at, request])

  // Fewer requests may have been run than were followed before.
  const index = results && request < results.length ? request : 0
  const run = results?.[index]?.run
  if (running || !results || !run) {
    return (
      <p className="p-3 text-sm">
        {running
          ? 'Running…'
          : `${blank ? 'Run the requests' : 'Run the tests'}, then follow one here: what each component was sent and what it gave back.`}
      </p>
    )
  }

  const name: Names = (id) => {
    const node = project.nodes.find((other) => other.id === id)
    return node ? displayName(node) : id
  }
  const moves = run.moves ?? []
  const stale = ranSignature !== designSignature(project)
  const current = moves[Math.min(at, moves.length - 1)]
  const answered = moves.findIndex((move) => move.after)

  // The buttons stay put while the moves scroll under them.
  return (
    <div className="flex h-full flex-col text-sm">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        <label className="flex items-center gap-1.5">
          Request
          <select
            className="rounded-md border border-line bg-surface px-2 py-1"
            value={index}
            onChange={(event) => follow(Number(event.target.value))}
          >
            {results.map((_, i) => (
              <option key={i} value={i}>
                {i + 1}. {tests[i]?.name}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className={runButton}
          // Pause still works if the design is changed while it plays.
          disabled={!playing && (!current || stale)}
          onClick={() => (playing ? pause() : void play())}
        >
          {playing ? (
            <IconPlayerPauseFilled size={14} aria-hidden="true" />
          ) : (
            <IconPlayerPlayFilled size={14} aria-hidden="true" />
          )}
          {playing ? 'Pause' : 'Play'}
        </button>
        <button type="button" className={button} disabled={at <= 0} onClick={() => pick(at - 1)}>
          <IconChevronLeft size={16} aria-hidden="true" />
          Previous
        </button>
        <button
          type="button"
          className={button}
          disabled={at >= moves.length - 1}
          onClick={() => pick(at + 1)}
        >
          Next
          <IconChevronRight size={16} aria-hidden="true" />
        </button>
        <button type="button" className={button} onClick={cycleSpeed}>
          Speed {speed}×
        </button>
        {current && (
          <span className="text-muted" aria-live="polite">
            Move {Math.min(at, moves.length - 1) + 1} of {moves.length}
          </span>
        )}
      </div>
      {/* Positioned, so the hidden words of each move scroll with it. */}
      <div className="relative flex min-h-0 flex-1 flex-col gap-2 overflow-auto px-3 py-2">
        {stale && (
          <p className="text-muted">The design has changed since this run, so run again.</p>
        )}
        {run.others && (
          <p className="text-muted">
            Only the first of the requests sent together is followed here.
          </p>
        )}
        {!current ? (
          <p>Nothing was sent. {run.error?.message}</p>
        ) : (
          <div className="grid items-start gap-3 lg:grid-cols-2">
            <ol ref={list} aria-label="Moves" className="flex min-w-0 flex-col">
              {moves.map((move, i) => (
                <li key={i}>
                  {i === answered && (
                    <p className="mt-2 mb-1 border-t border-line pt-1 text-xs font-semibold tracking-wide text-muted uppercase">
                      After the user had an answer
                    </p>
                  )}
                  <button
                    type="button"
                    aria-current={move === current ? 'step' : undefined}
                    onClick={() => pick(i)}
                    className={`flex w-full cursor-pointer items-baseline gap-2 rounded-md border px-2 py-1 text-left focus-visible:outline-2 ${
                      move === current ? 'border-ink bg-page' : 'border-transparent hover:bg-page'
                    }`}
                  >
                    {/* A person's time isn't modelled, nor is what comes after it. */}
                    <span className="w-14 shrink-0 text-right text-xs whitespace-nowrap text-muted tabular-nums">
                      {!move.after && move.kind !== 'person' && `${Math.round(move.atMs)} ms`}
                    </span>
                    <span className="flex min-w-0 flex-col">
                      <Line move={move} name={name} />
                      {move.kind !== 'person' && (
                        <code className="truncate text-xs text-muted">{move.data}</code>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ol>
            <div
              aria-label="The picked move"
              role="region"
              className="flex min-w-0 flex-col gap-2 lg:sticky lg:top-0"
            >
              <Detail moves={moves} move={current} name={name} />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
