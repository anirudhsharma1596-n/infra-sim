import { useMemo } from 'react'
import {
  balancers,
  scenarios,
  SERVERS,
  simulate,
  SLOW,
  type BalancerAnswers,
  type BalancerRun,
} from '../../engine/labs/balancer.ts'
import { useAnswers } from '../../store/labStore.ts'
import { time } from '../format.ts'
import { LabFrame } from './LabFrame.tsx'
import { Bars, Heading } from './parts.tsx'

const cell = 'border-b border-line px-2 py-1'

const compare = () =>
  balancers.map(({ name, make }) => ({
    name,
    alike: simulate(make(), scenarios.alike),
    uneven: simulate(make(), scenarios.uneven),
  }))

const sentTo = (run: BalancerRun) =>
  SERVERS.map((server, i) => ({
    label: i === SLOW ? `${server} (slow)` : server,
    value: run.sent[i]!,
    color: `var(--series-${i + 1})`,
  }))

function Picture() {
  const answers = useAnswers<BalancerAnswers>('load-balancing')
  const others = useMemo(() => compare(), [])
  const rows = [...others, ...(answers ? [{ name: 'Yours', ...answers }] : [])]

  return (
    <>
      <div className="flex flex-col gap-1">
        <Heading>How long the slowest 1 in 100 takes</Heading>
        <table className="w-full text-left tabular-nums">
          <thead className="text-xs text-muted">
            <tr>
              {['Way of choosing', 'Servers alike', 'C is slow'].map((title) => (
                <th key={title} scope="col" className={cell}>
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.name} data-testid="balancer-row">
                <th scope="row" className={`${cell} font-medium`}>
                  {row.name}
                </th>
                <td className={cell}>{time(row.alike.p99)}</td>
                <td className={cell}>{time(row.uneven.p99)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {answers && (
        <div className="flex flex-col gap-1">
          <Heading>Where yours sent requests, with C slow</Heading>
          <Bars rows={sentTo(answers.uneven)} />
        </div>
      )}
    </>
  )
}

export function BalancerLab() {
  return (
    <LabFrame id="load-balancing" title="Load balancing" signature="pick(servers, req)">
      <p>
        Four servers, each able to work on four requests at once, and 100 requests a second. Most
        take 50 ms; one in ten takes 500 ms.
      </p>
      <p>
        Taking turns is fine while the servers are alike. Then one of them, C, starts taking four
        times as long over everything.
      </p>
      <p className="font-semibold">
        Your task: stay quick in both cases, using what you know about each server.
      </p>
      <Picture />
    </LabFrame>
  )
}
