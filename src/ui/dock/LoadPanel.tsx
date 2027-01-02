import {
  IconAdjustmentsHorizontal,
  IconBroadcast,
  IconChevronDown,
  IconChevronUp,
  IconPlayerPauseFilled,
  IconPlayerPlayFilled,
} from '@tabler/icons-react'
import { assumed } from '../../catalog/facts/aws.ts'
import { crossZoneMs, hopMs, timeoutMs } from '../../catalog/facts/latency.ts'
import { setupOf } from '../../catalog/setup.ts'
import { displayName } from '../../engine/design.ts'
import { paymentTotals } from '../../engine/load/soFar.ts'
import type { LoadResult } from '../../engine/load/types.ts'
import { errorText } from '../../engine/logic/judge.ts'
import type { Project } from '../../engine/project.ts'
import { scenarioOf } from '../../scenarios/index.ts'
import { useDesignStore } from '../../store/designStore.ts'
import { useDockStore } from '../../store/dockStore.ts'
import { useLoadStore, type LoadRun } from '../../store/loadStore.ts'
import { loadSignature } from '../../store/signature.ts'
import { button, live as liveButton, run } from '../buttons.ts'
import { describeSize } from '../describeSize.ts'
import { count, money, nines, percent, time } from '../format.ts'
import { LoadPayments } from './Charges.tsx'
import { Availability, CostResults } from './CostResults.tsx'
import { Failures } from './Failures.tsx'
import { LiveRun } from './LiveRun.tsx'
import { LoadCharts } from './LoadCharts.tsx'
import { Review } from './Review.tsx'
import { TrafficControls } from './TrafficControls.tsx'
import { LoadTries } from './Tries.tsx'
import { Verdict, type Tone } from './Verdict.tsx'

const heading = 'text-xs font-semibold tracking-wide text-muted uppercase'
const cell = 'border-b border-line px-2 py-1'

const missed = (result: LoadResult) =>
  Object.values(result.summary.types).filter((type) => !type.meets)

/** Queues with work still waiting at the end. Requests can be quick all the same. */
const behind = (result: LoadResult) =>
  result.queues.filter((queue) => queue.left > 0 && queue.oldestS >= 5)

export function LoadPanel() {
  const { running, latest, kept, failure, ranSignature, second, live } = useLoadStore()
  const project = useDesignStore((state) => state.project)
  const chosen = useDockStore((state) => state.settings)
  const stale = latest !== null && ranSignature !== loadSignature(project)
  // Results come first: the settings fold away once there is something to read.
  const settings = chosen ?? !latest

  let status = 'Run the load test to see how your design copes with this traffic.'
  let tone: Tone = 'none'
  if (running) status = 'Running…'
  else if (latest) {
    const labels = missed(latest.result).map((type) => type.label)
    // A stream is named once, however many of its readers are behind.
    const named = (queues: LoadResult['queues']) => [
      ...new Set(queues.map((queue) => queue.component)),
    ]
    const stuck = named(behind(latest.result))
    const limit = scenarioOf(project).load.maxQueueWaitS
    const late = named(
      latest.result.queues.filter((queue) => limit !== undefined && queue.oldestS > limit),
    )
    // Quick answers are no good if the money is wrong. Where the challenge says
    // nobody may pay twice, that is a miss and not just a warning.
    const strict = scenarioOf(project).load.chargesOnce
    const money = paymentTotals(latest.result.ticks)
    const twice = Math.round(money?.twice ?? 0)
    const toldFailed = Math.round(money?.toldFailed ?? 0)
    const wronged = twice
      ? `${count(twice)} customers were charged twice`
      : toldFailed
        ? `${count(toldFailed)} customers were charged and told it failed`
        : null
    status = labels.length
      ? `✗ Misses the targets for ${labels.join(' and ')}`
      : late.length
        ? `✗ Messages wait over ${limit} s in ${late.join(' and ')}`
        : stuck.length
          ? `▲ Every request meets its target, but work is piling up in ${stuck.join(' and ')}`
          : wronged
            ? `${strict && twice ? '✗' : '▲'} Every request meets its target, but ${wronged}`
            : '✓ Meets every target'
    tone =
      labels.length || late.length || (strict && twice)
        ? 'fail'
        : stuck.length || wronged
          ? 'warn'
          : 'pass'
    if (stale) {
      status += '. Something has changed since, so run again.'
      tone = 'warn'
    }
  }

  // While a run plays, it is all there is to see.
  if (live) {
    return (
      <div className="flex flex-col gap-3 p-3 text-sm">
        <LiveRun live={live} />
      </div>
    )
  }

  const Chevron = settings ? IconChevronUp : IconChevronDown

  return (
    <div className="flex flex-col gap-3 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={run}
          disabled={running}
          onClick={() => void useLoadStore.getState().run()}
        >
          <IconPlayerPlayFilled size={15} aria-hidden="true" />
          Run load test
        </button>
        <button
          type="button"
          className={liveButton}
          title="A live run plays 10 minutes, and you can change things on the way."
          disabled={running}
          onClick={() => void useLoadStore.getState().startLive()}
        >
          <IconBroadcast size={16} aria-hidden="true" />
          Start live run
        </button>
        <span className="ml-auto text-xs text-muted" data-testid="traffic-line">
          {trafficLine(project)}
        </span>
        <button
          type="button"
          className={button}
          aria-expanded={settings}
          onClick={() => useDockStore.getState().showSettings(!settings)}
        >
          <IconAdjustmentsHorizontal size={16} aria-hidden="true" className="text-tab-load" />
          Traffic and failures
          <Chevron size={15} aria-hidden="true" />
        </button>
      </div>
      {settings && (
        <div className="flex flex-col gap-3 rounded-lg border border-line p-3">
          <TrafficControls />
          <Failures />
          <p className="text-xs text-muted">
            A live run plays 10 minutes, and you can change things on the way.
          </p>
        </div>
      )}
      <Review />
      {failure && (
        <p role="alert" className="rounded-md border border-fail px-2 py-1.5">
          <span aria-hidden="true">⚠ </span>
          {failure}
        </p>
      )}
      <Verdict tone={tone}>{status}</Verdict>
      {latest && (
        <>
          {latest.live && (
            <p className="text-xs text-muted">
              These are the results of your live run, as far as you played it, changes included.
              Cost and availability are for your design as it is set up.
            </p>
          )}
          <Headlines result={latest.result} />
          <Results result={latest.result} />
          <LoadPayments ticks={latest.result.ticks} />
          <LoadTries ticks={latest.result.ticks} />
          <Compare latest={latest} kept={kept} />
          <Events result={latest.result} />
          {!stale && <Playback result={latest.result} />}
          <LoadCharts result={latest.result} second={second} />
          {latest.result.cost && (
            <CostResults cost={latest.result.cost} averageRps={latest.traffic.averageRps} />
          )}
          {!stale && <Availability result={latest.result} />}
        </>
      )}
      <Assumptions />
    </div>
  )
}

/** The traffic and failures set up, in a line, for when their settings are folded. */
function trafficLine({ traffic, failures }: Project) {
  return [
    `${count(traffic.rps)} requests/s`,
    `${traffic.durationS} s`,
    traffic.pattern,
    failures.length === 1 && '1 failure',
    failures.length > 1 && `${failures.length} failures`,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** The numbers worth seeing before anything else. */
function Headlines({ result }: { result: LoadResult }) {
  const { summary, cost } = result
  const numbers = [
    ['Slowest 1% (p99)', time(summary.p99Ms)],
    ['Errors', percent(summary.errorRate)],
    ['Answered a second', count(summary.throughput)],
    ['Cost a month', cost ? money(cost.totalUsd) : '—'],
  ]

  return (
    <dl className="grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-2" data-testid="headlines">
      {numbers.map(([label, value]) => (
        <div key={label} className="rounded-lg border border-line px-3 py-2">
          <dt className="text-xs text-muted">{label}</dt>
          <dd className="text-xl font-semibold">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function Events({ result }: { result: LoadResult }) {
  if (!result.events.length) return null
  return (
    <section aria-label="What happened">
      <h4 className={heading}>What happened</h4>
      <ol className="flex flex-col gap-0.5" data-testid="events">
        {result.events.map((event, i) => (
          <li key={i}>
            <span className="text-muted tabular-nums">Second {event.second}:</span> {event.text}
          </li>
        ))}
      </ol>
    </section>
  )
}

function Results({ result }: { result: LoadResult }) {
  const maxErrorRate = useDesignStore(
    (state) => scenarioOf(state.project).load.maxErrorRate,
  )

  return (
    <div className="flex flex-col items-start gap-2" data-testid="load-results">
      <div className="w-full overflow-x-auto">
        <table className="w-full text-left tabular-nums">
          <caption className="sr-only">
            Results for each kind of request, over the whole run
          </caption>
          <thead className="text-xs text-muted">
            <tr>
              {['Request', 'p50', 'p95', 'p99', 'p99 target', 'Errors', 'Result'].map((title) => (
                <th key={title} scope="col" className={cell}>
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Object.entries(result.summary.types).map(([name, type]) => (
              <tr key={name} data-testid={`load-${name}`}>
                <th scope="row" className={`${cell} font-medium`}>
                  {type.label}
                </th>
                <td className={cell}>{time(type.p50Ms)}</td>
                <td className={cell}>{time(type.p95Ms)}</td>
                <td className={cell}>{time(type.p99Ms)}</td>
                <td className={cell}>under {time(type.targetP99Ms)}</td>
                <td className={cell}>{percent(type.errorRate)}</td>
                <td className={`${cell} font-semibold ${type.meets ? 'text-pass' : 'text-fail'}`}>
                  {type.meets ? '✓ Meets' : '✗ Misses'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted">
        Errors must be under {percent(maxErrorRate)}. Latency counts answered
        requests only. All of this is an estimate from a model, not a measurement.
      </p>
      <p>
        <strong>Bottleneck: </strong>
        {result.bottleneck.text}
      </p>
      {result.errors.map((error) => (
        <div key={errorText(error)} className="flex flex-wrap items-center gap-2">
          <span>{errorText(error)}</span>
          {error.line !== null && (
            <button
              type="button"
              className={button}
              onClick={() => useDockStore.getState().openCode(error.component, error.line!)}
            >
              Show {error.component}, line {error.line}
            </button>
          )}
        </div>
      ))}
      {result.work?.map((item) => (
        <p key={`${item.caller}|${item.component}`} data-testid="work">
          <code>{item.caller}</code> runs <code>{item.component}</code>:{' '}
          {item.over ? 'more than ' : 'about '}
          <strong>{count(item.steps)} steps</strong> on {count(item.items)} items, which is about{' '}
          {time(item.ms)} of each call (estimate).
        </p>
      ))}
      {result.tokens?.map(({ component, perRequest }) => (
        <p key={component} data-testid="tokens">
          <code>{component}</code> is sent about <strong>{count(perRequest)} tokens</strong> for
          each request (estimate).
        </p>
      ))}
      <Queues result={result} />
      <Hits result={result} />
    </div>
  )
}

/** How each queue kept up, which no request's latency shows. */
function Queues({ result }: { result: LoadResult }) {
  if (result.queues.length === 0) return null

  return (
    <ul className="flex flex-col gap-0.5" data-testid="queues">
      {result.queues.map((queue) => (
        <li key={`${queue.component}>${queue.reader ?? ''}`}>
          <code>{queue.component}</code>
          {queue.reader && (
            <>
              {' '}
              for <code>{queue.reader}</code>
            </>
          )}
          : at most <strong>{count(queue.peakBacklog)}</strong> {queue.reader ? 'events' : 'messages'}{' '}
          waiting, the longest for <strong>{count(queue.oldestS)} s</strong>.{' '}
          {queue.left ? `${count(queue.left)} were left at the end.` : 'All were handled.'}
        </li>
      ))}
    </ul>
  )
}

function Hits({ result }: { result: LoadResult }) {
  if (result.hitRatios.length === 0) return <p className="text-muted">Nothing is cached.</p>

  return (
    <ul className="flex flex-col gap-0.5">
      {result.hitRatios.map((hit) => (
        <li key={`${hit.holder}${hit.key}`}>
          <code>
            {hit.holder}
            {hit.inMemory ? ' memory' : ''}
          </code>
          , <code>{hit.key}</code>
          {hit.items && ` and other ${hit.items}`}: <strong>{percent(hit.ratio)}</strong> of lookups
          hit
          {hit.own && ' with your eviction code (approximate)'}
        </li>
      ))}
    </ul>
  )
}

function Compare({ latest, kept }: { latest: LoadRun; kept: LoadRun | null }) {
  const { keep, forget } = useLoadStore.getState()

  const rows: [string, (run: LoadRun) => string][] = [
    ['Peak requests/s', (run) => count(run.traffic.rps)],
    ['Cost a month', (run) => (run.result.cost ? money(run.result.cost.totalUsd) : '—')],
    ...(latest.result.tokens ?? []).map(
      ({ component }): [string, (run: LoadRun) => string] => [
        `Tokens sent to ${component} a request`,
        (run) => {
          const found = run.result.tokens?.find((item) => item.component === component)
          return found ? count(found.perRequest) : '—'
        },
      ],
    ),
    ['Answered/s, on average', (run) => count(run.result.summary.throughput)],
    ['p50', (run) => time(run.result.summary.p50Ms)],
    ['p95', (run) => time(run.result.summary.p95Ms)],
    ['p99', (run) => time(run.result.summary.p99Ms)],
    ['Errors', (run) => percent(run.result.summary.errorRate)],
    ...Object.entries(latest.result.summary.types).flatMap(
      ([name, type]): [string, (run: LoadRun) => string][] => [
        [`${type.label} p99`, (run) => time(run.result.summary.types[name]?.p99Ms ?? null)],
        [`${type.label} errors`, (run) => percent(run.result.summary.types[name]?.errorRate ?? 0)],
      ],
    ),
    ...Object.entries(latest.result.summary.types).map(
      ([name, type]): [string, (run: LoadRun) => string] => [
        `${type.label} availability`,
        (run) => {
          const share = run.result.availability[name]
          return share === undefined ? '—' : nines(share)
        },
      ],
    ),
    ['Bottleneck', (run) => run.result.bottleneck.text],
  ]

  return (
    <div className="flex flex-col items-start gap-2">
      <div className="flex gap-2">
        <button type="button" className={button} disabled={kept === latest} onClick={keep}>
          {kept === latest ? 'Kept' : 'Keep to compare'}
        </button>
        {kept && (
          <button type="button" className={button} onClick={forget}>
            Forget the kept run
          </button>
        )}
      </div>
      {kept && kept !== latest && (
        <div className="w-full overflow-x-auto">
          <table className="w-full text-left tabular-nums" data-testid="comparison">
            <caption className="sr-only">The kept run beside the latest run</caption>
            <thead className="text-xs text-muted">
              <tr>
                <td className={cell} />
                <th scope="col" className={cell}>
                  Kept
                </th>
                <th scope="col" className={cell}>
                  Latest
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([label, value]) => (
                <tr key={label}>
                  <th scope="row" className={`${cell} font-medium`}>
                    {label}
                  </th>
                  <td className={cell}>{value(kept)}</td>
                  <td className={cell}>{value(latest)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function Playback({ result }: { result: LoadResult }) {
  const second = useLoadStore((state) => state.second)
  const playing = useLoadStore((state) => state.playing)
  const { showSecond, togglePlay } = useLoadStore.getState()

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className={button} onClick={togglePlay}>
        {playing ? (
          <IconPlayerPauseFilled size={14} aria-hidden="true" />
        ) : (
          <IconPlayerPlayFilled size={14} aria-hidden="true" />
        )}
        {playing ? 'Pause' : 'Play'}
      </button>
      <label className="flex min-w-0 flex-1 items-center gap-2">
        <span className="whitespace-nowrap">Canvas shows second {second}</span>
        <input
          type="range"
          className="min-w-24 flex-1"
          min={0}
          max={result.ticks.length - 1}
          value={second}
          onChange={(event) => showSecond(Number(event.target.value))}
        />
      </label>
    </div>
  )
}

function Assumptions() {
  const project = useDesignStore((state) => state.project)
  const { audience, requests, giveUpMs = timeoutMs.value } = scenarioOf(project).load
  const sized = project.nodes.flatMap((node) => {
    const { model } = setupOf(project, node)
    return model ? [{ node, model }] : []
  })

  return (
    <details>
      <summary className={`${heading} cursor-pointer`}>What these numbers assume</summary>
      <ul className="mt-1 flex list-disc flex-col gap-1 pl-4 text-muted">
        {sized.map(({ node, model }) => (
          <li key={node.id}>
            <span className="text-ink">{displayName(node)}:</span> {describeSize(node.type, model)}
          </li>
        ))}
        <li>
          Sizes come from each component's settings. Select one to see its numbers, with their
          sources. Times taken are all estimates.
        </li>
        <li>
          {[
            // One video, as where there are no videos at all, is not worth saying.
            project.scenarioId === 'blank'
              ? `${count(audience.items ?? 0)} items`
              : audience.videos > 1 && `${count(audience.videos)} videos`,
            `${count(audience.users)} users`,
          ]
            .filter(Boolean)
            .join(' and ')}
          , the popular ones asked for far more often (made up).
        </li>
        <li>
          Responses of{' '}
          {requests
            .map((request) => `${count(request.responseKb)} KB (${request.label.toLowerCase()})`)
            .join(', ')}
          , and {assumed.natKbPerCall.value} KB for each call through NAT (estimate).
        </li>
        <li>
          {hopMs.value} ms to cross each arrow, {crossZoneMs.value} ms more between zones, and users
          give up after {time(giveUpMs)} (estimate).
        </li>
        <li>Caches have had time to fill. Only caching through memory or a Cache counts.</li>
      </ul>
    </details>
  )
}
