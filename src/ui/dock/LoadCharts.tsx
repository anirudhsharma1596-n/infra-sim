import { useState } from 'react'
import { displayName } from '../../engine/design.ts'
import { retried, type SoFar } from '../../engine/load/soFar.ts'
import { useDesignStore } from '../../store/designStore.ts'
import { TimeChart } from '../charts/TimeChart.tsx'
import { count, percent, time } from '../format.ts'
import { button } from '../buttons.ts'

const percentage = (value: number) => `${Math.round(value * 10) / 10}%`
const heading = 'text-xs font-semibold tracking-wide text-muted uppercase'

/** A finished run has all of this, and so does one still playing. */
type Charted = Pick<SoFar, 'ticks' | 'summary'>

export function LoadCharts({ result, second }: { result: Charted; second?: number }) {
  const nodes = useDesignStore((state) => state.project.nodes)
  const { ticks, summary } = result
  const name = (id: string) => {
    const node = nodes.find((other) => other.id === id)
    return node ? displayName(node) : id
  }

  const overall = ticks.map((tick) => ({
    second: tick.second,
    offered: tick.offered,
    throughput: tick.throughput,
    p50: tick.p50Ms,
    p95: tick.p95Ms,
    p99: tick.p99Ms,
    errors: tick.errorRate * 100,
  }))
  const used = Object.entries(summary.nodes).filter(([, node]) => node.peakArrivals > 0)
  const queued = used.filter(([, node]) => node.peakQueue >= 1)
  // A circuit breaker has no size, so how busy it is says nothing.
  const breakers = used.filter(([id]) => ticks[0]?.nodes[id]?.breaker)
  const sized = used.filter((item) => !breakers.includes(item))
  const again = new Set(retried(ticks).map((box) => box.component))
  const calls = used.filter((item) => breakers.includes(item) || again.has(item[0]))
  const busiest = Math.max(1, ...used.map(([, node]) => node.peakUtilisation))
  // One scale for all the busy charts, so they can be compared.
  const top = Math.ceil((busiest * 100) / 50) * 50

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 xl:grid-cols-3">
        <TimeChart
          title="Requests per second"
          data={overall}
          second={second}
          format={count}
          series={[
            { key: 'offered', name: 'Sent', color: 'var(--series-1)' },
            { key: 'throughput', name: 'Answered', color: 'var(--series-2)' },
          ]}
        />
        <TimeChart
          title="Latency"
          data={overall}
          second={second}
          format={time}
          series={[
            { key: 'p50', name: 'p50', color: 'var(--p50)' },
            { key: 'p95', name: 'p95', color: 'var(--p95)' },
            { key: 'p99', name: 'p99', color: 'var(--p99)' },
          ]}
        />
        <TimeChart
          title="Errors"
          data={overall}
          second={second}
          format={percentage}
          series={[{ key: 'errors', name: 'Errors', color: 'var(--series-1)' }]}
        />
      </div>

      {calls.length > 0 && (
        <section className="flex flex-col gap-1" aria-label="Calls a second">
          <h4 className={heading}>Calls a second</h4>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            {calls.map((item) => {
              const [id] = item
              const breaker = breakers.includes(item)
              return (
                <TimeChart
                  key={id}
                  title={name(id)}
                  data={ticks.map((tick) => {
                    const { arrivals, rejected, repeats = 0 } = tick.nodes[id]!
                    const other = breaker ? arrivals - rejected : repeats
                    return { second: tick.second, calls: arrivals, other }
                  })}
                  second={second}
                  height={140}
                  format={count}
                  series={[
                    {
                      key: 'calls',
                      name: breaker ? 'Sent to it' : 'Calls',
                      color: 'var(--series-1)',
                    },
                    {
                      key: 'other',
                      name: breaker ? 'Passed on' : 'Tries again',
                      color: 'var(--series-2)',
                    },
                  ]}
                />
              )
            })}
          </div>
        </section>
      )}

      <section className="flex flex-col gap-1">
        <h4 className={heading}>How busy each component is</h4>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-4">
          {sized.map(([id]) => (
            <TimeChart
              key={id}
              title={name(id)}
              data={ticks.map((tick) => ({
                second: tick.second,
                busy: tick.nodes[id]!.utilisation * 100,
              }))}
              second={second}
              height={110}
              max={top}
              marks={top > 100 ? [0, 100, top] : [0, 50, 100]}
              limit={{ value: 100, label: 'full' }}
              format={percentage}
              series={[{ key: 'busy', name: 'Busy', color: 'var(--series-1)' }]}
            />
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-1">
        <h4 className={heading}>Requests waiting</h4>
        {queued.length === 0 ? (
          <p className="text-muted">Nothing had a queue.</p>
        ) : (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-4">
            {queued.map(([id]) => (
              <TimeChart
                key={id}
                title={name(id)}
                data={ticks.map((tick) => ({
                  second: tick.second,
                  waiting: tick.nodes[id]!.queue,
                }))}
                second={second}
                height={110}
                format={count}
                series={[{ key: 'waiting', name: 'Waiting', color: 'var(--series-1)' }]}
              />
            ))}
          </div>
        )}
      </section>

      <Numbers result={result} />
    </div>
  )
}

/** The charts as a table, for those who can't or would rather not read them. */
function Numbers({ result }: { result: Charted }) {
  const [open, setOpen] = useState(false)

  return (
    <div className="flex flex-col items-start gap-2">
      <button type="button" className={button} aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Hide the numbers' : 'Show the numbers'}
      </button>
      {open && (
        <table className="w-full text-right text-xs tabular-nums">
          <thead className="text-muted">
            <tr>
              {['Second', 'Sent/s', 'Answered/s', 'p50', 'p95', 'p99', 'Errors'].map((title) => (
                <th key={title} scope="col" className="border-b border-line px-2 py-1">
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {result.ticks.map((tick) => (
              <tr key={tick.second}>
                <th scope="row" className="px-2 font-normal">
                  {tick.second}
                </th>
                <td className="px-2">{count(tick.offered)}</td>
                <td className="px-2">{count(tick.throughput)}</td>
                <td className="px-2">{time(tick.p50Ms)}</td>
                <td className="px-2">{time(tick.p95Ms)}</td>
                <td className="px-2">{time(tick.p99Ms)}</td>
                <td className="px-2">{percent(tick.errorRate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
