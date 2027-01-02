import { IconEye, IconStar, IconStarFilled } from '@tabler/icons-react'
import { useMemo, useState } from 'react'
import type { Scenario } from '../../engine/logic/types.ts'
import { RECOVER_S } from '../../engine/stars.ts'
import { scenarioOf } from '../../scenarios/index.ts'
import { useDesignStore } from '../../store/designStore.ts'
import { useProgressStore } from '../../store/progressStore.ts'
import { starsSignature, useStarsStore } from '../../store/starsStore.ts'
import { button } from '../buttons.ts'
import { count, money, percent, time } from '../format.ts'
import { StarRow } from '../StarRow.tsx'
import { Solution } from './Solution.tsx'

function goalsOf(scenario: Scenario, budgetUsd: number) {
  const { traffic } = scenario.createProject()
  const { requests, maxErrorRate, maxQueueWaitS, chargesOnce } = scenario.load
  const targets = requests.map(({ label, p99Ms }) => `${label} under ${time(p99Ms)}`).join(', ')
  const waits =
    maxQueueWaitS === undefined ? '' : ` No message waits more than ${maxQueueWaitS} s to be handled.`
  const once = chargesOnce ? ' Nobody is charged twice.' : ''
  return [
    { name: 'It works', detail: `All ${scenario.tests.length} tests pass.` },
    {
      name: 'It handles the traffic',
      detail: `At ${count(traffic.rps)} requests a second, p99 stays at: ${targets}. Under ${percent(maxErrorRate)} of requests fail.${waits}${once}`,
    },
    {
      name: 'It survives, within budget',
      detail: `After losing any one zone, the targets are met again within ${RECOVER_S / 60} minutes. It costs ${money(budgetUsd)} a month or less, at ${count(traffic.averageRps)} requests a second on average.`,
    },
  ]
}

/** The three goals of a challenge, and how the design did. */
export function Stars() {
  const project = useDesignStore((state) => state.project)
  const { last, failure } = useStarsStore()
  const kept = useProgressStore((state) => state.progress[project.scenarioId])
  const scenario = scenarioOf(project)
  const signature = useMemo(() => last && starsSignature(project), [last, project])
  const [showing, setShowing] = useState(false)
  if (scenario.budgetUsd === undefined) return null
  const stale = last !== null && last.signature !== signature

  return (
    <section aria-label="Stars" className="flex flex-col gap-2">
      <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">
        {last ? `${last.result.stars} of 3 stars` : 'Three stars'}
      </h3>
      {kept?.tried && (
        <p className="flex items-center gap-1.5">
          Your best: <StarRow progress={kept} />
        </p>
      )}
      {kept?.afterSolution && <p className="text-muted">Earned after seeing the solution.</p>}
      <ol className={`flex flex-col gap-2 ${stale ? 'opacity-60' : ''}`}>
        {goalsOf(scenario, scenario.budgetUsd).map(({ name, detail }, i) => {
          const check = last?.result.checks[i]
          const earned = check?.passed === true
          const Star = earned ? IconStarFilled : IconStar
          return (
            <li
              key={name}
              data-testid={`star-${i + 1}`}
              className={`flex gap-2 rounded-lg border p-2.5 ${
                earned ? 'border-gold bg-gold/10' : 'border-line'
              }`}
            >
              <Star
                size={18}
                aria-hidden="true"
                className={`mt-0.5 shrink-0 ${earned ? 'text-gold-ink' : 'text-muted'}`}
              />
              <div className="flex min-w-0 flex-col gap-1">
                <p className="relative font-semibold">
                  {name}
                  {check && (
                    <span className="sr-only">
                      : {earned ? 'earned' : check.passed === null ? 'not checked' : 'missed'}
                    </span>
                  )}
                </p>
                <p className="text-muted">{detail}</p>
                {check?.reasons.map((reason) => (
                  <p key={reason} className="break-words text-fail">
                    ⚠ {reason}
                  </p>
                ))}
              </div>
            </li>
          )
        })}
      </ol>
      {stale && <p>Your design changed since this check.</p>}
      {failure && (
        <p role="alert" className="text-fail">
          ⚠ {failure}
        </p>
      )}
      <button
        type="button"
        className={`${button} self-start`}
        disabled={!kept?.tried}
        onClick={() => {
          useProgressStore.getState().sawSolution(project.scenarioId)
          setShowing(true)
        }}
      >
        <IconEye size={16} aria-hidden="true" className="text-tab-coach" />
        Show solution
      </button>
      {!kept?.tried && <p className="text-muted">It opens after your first check.</p>}
      {showing && <Solution onClose={() => setShowing(false)} />}
    </section>
  )
}
