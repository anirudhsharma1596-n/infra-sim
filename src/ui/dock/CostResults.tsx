import { setupOf } from '../../catalog/setup.ts'
import { HOURS, type CostLine, type CostReport, type Part } from '../../engine/cost/cost.ts'
import { displayName } from '../../engine/design.ts'
import type { LoadResult } from '../../engine/load/types.ts'
import { useDesignStore } from '../../store/designStore.ts'
import { count, money, nines, outage } from '../format.ts'
import { Source } from '../Source.tsx'

const heading = 'text-xs font-semibold tracking-wide text-muted uppercase'
const cell = 'border-b border-line px-2 py-1'

const parts: [Part, string][] = [
  ['servers', 'Servers and capacity'],
  ['requests', 'Requests'],
  ['storage', 'Storage'],
  ['transfer', 'Data transfer'],
]

const sum = (lines: CostLine[]) => lines.reduce((total, line) => total + line.usd, 0)

export function CostResults({ cost, averageRps }: { cost: CostReport; averageRps: number }) {
  const components = [...new Set(cost.lines.map((line) => line.component))]

  return (
    <section className="flex flex-col gap-1" aria-label="Monthly cost">
      <h4 className={heading}>Monthly cost</h4>
      <p>
        <strong className="tabular-nums">{money(cost.totalUsd)}</strong> a month at{' '}
        {count(averageRps)} requests/s on average. An estimate.
      </p>
      <div className="w-full overflow-x-auto">
        <table className="w-full text-right tabular-nums" data-testid="cost">
          <caption className="sr-only">Monthly cost of each component, by kind of charge</caption>
          <thead className="text-xs text-muted">
            <tr>
              <th scope="col" className={`${cell} text-left`}>
                Component
              </th>
              {[...parts.map(([, title]) => title), 'Total'].map((title) => (
                <th key={title} scope="col" className={cell}>
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {components.map((id) => {
              const own = cost.lines.filter((line) => line.component === id)
              return (
                <tr key={id} data-testid={`cost-${id}`}>
                  <th scope="row" className={`${cell} text-left font-medium`}>
                    {own[0]!.name}
                  </th>
                  {parts.map(([part]) => {
                    const lines = own.filter((line) => line.part === part)
                    return (
                      <td key={part} className={cell}>
                        {lines.length ? money(sum(lines)) : '—'}
                      </td>
                    )
                  })}
                  <td className={`${cell} font-semibold`}>{money(sum(own))}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <details>
        <summary className="cursor-pointer text-xs text-muted">Each charge and its price</summary>
        <ul className="mt-1 flex flex-col gap-0.5 text-xs">
          {cost.lines.map((line, i) => (
            <li key={i}>
              {line.name}, {line.what}: <span className="tabular-nums">{money(line.usd)}</span>{' '}
              <Source
                source={line.source}
                estimate={line.estimate}
                checkedOn={line.estimate ? null : '2027-01-01'}
              />
            </li>
          ))}
        </ul>
        <p className="mt-1 text-xs text-muted">
          A month is {HOURS} hours. Prices are on demand in US East (N. Virginia), with no free
          tier. Data moved between zones isn't counted.
        </p>
      </details>
    </section>
  )
}

export function Availability({ result }: { result: LoadResult }) {
  const project = useDesignStore((state) => state.project)
  const rows = Object.entries(result.availability)
  if (!rows.length) return null

  // Each component's own promise, so every number here has a source.
  const promises = project.nodes.flatMap((node) => {
    const { promise } = setupOf(project, node)
    return promise ? [{ id: node.id, name: displayName(node), promise }] : []
  })

  return (
    <section className="flex flex-col gap-1" aria-label="Availability">
      <h4 className={heading}>Availability AWS promises</h4>
      <table className="w-full text-left tabular-nums" data-testid="availability">
        <caption className="sr-only">
          The share of each month AWS promises each kind of request can be answered
        </caption>
        <thead className="text-xs text-muted">
          <tr>
            {['Request', 'Promised', 'Allowed downtime a month'].map((title) => (
              <th key={title} scope="col" className={cell}>
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, share]) => (
            <tr key={name}>
              <th scope="row" className={`${cell} font-medium`}>
                {result.summary.types[name]?.label ?? name}
              </th>
              <td className={cell}>{nines(share)}</td>
              <td className={cell}>{outage(share)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-muted">
        Worked out from AWS's service level agreements, taking the parts to fail independently. It
        is what AWS promises before it owes credit, not a measurement, and leaves out mistakes of
        your own.
      </p>
      <details>
        <summary className="cursor-pointer text-xs text-muted">Each promise used</summary>
        <ul className="mt-1 flex flex-col gap-0.5 text-xs">
          {promises.map(({ id, name, promise }) => (
            <li key={id}>
              {name}: {nines(promise.value)} <Source {...promise} />
            </li>
          ))}
        </ul>
      </details>
    </section>
  )
}
