import { useMemo } from 'react'
import { MAX_EXPLAINED, type Explanation } from '../../coach/explain.ts'
import { provider } from '../../coach/model.ts'
import type { Finding } from '../../engine/coach.ts'
import { checkDesign, coachingOf, keyOf, useCoachStore } from '../../store/coachStore.ts'
import { useDesignStore } from '../../store/designStore.ts'
import { useLoadStore } from '../../store/loadStore.ts'
import { useRunStore } from '../../store/runStore.ts'
import { Review } from './Review.tsx'
import { button } from './styles.ts'

export function CoachPanel() {
  const project = useDesignStore((state) => state.project)
  const results = useRunStore((state) => state.results)
  const testsSignature = useRunStore((state) => state.ranSignature)
  const testing = useRunStore((state) => state.running)
  const testFailure = useRunStore((state) => state.failure)
  const latest = useLoadStore((state) => state.latest)
  const loadSignature = useLoadStore((state) => state.ranSignature)
  const loading = useLoadStore((state) => state.running)
  const loadFailure = useLoadStore((state) => state.failure)
  const { asking, askedFor, explanations, failure } = useCoachStore()
  const { ask, stop } = useCoachStore.getState()

  const { findings, tested, loaded } = useMemo(
    () => coachingOf(project, { results, testsSignature, latest, loadSignature }),
    [project, results, testsSignature, latest, loadSignature],
  )
  const current = askedFor === keyOf(findings)
  const checking = testing || loading
  const missing = [!tested && 'tests', !loaded && 'load test'].filter(Boolean).join(' and the ')

  return (
    <div className="flex flex-col gap-3 p-3 text-sm">
      <p className="text-xs text-muted">
        The app checks your design, and {provider.name}, {provider.where}, explains what it finds.
        The findings are the app’s own. {provider.name}’s explanations can be wrong.
      </p>
      <Review />
      {missing && (
        <div className="flex flex-col items-start gap-1.5">
          <p>The {missing} haven’t run on this design yet, so there is more to find.</p>
          <button
            type="button"
            className={`${button} border-ink font-semibold`}
            disabled={checking}
            onClick={() => void checkDesign()}
          >
            {checking ? 'Checking…' : 'Check my design'}
          </button>
        </div>
      )}
      {[!tested && testFailure, !loaded && loadFailure].map(
        (text) =>
          text && (
            <p key={text} role="alert" className="text-fail">
              ⚠ {text}
            </p>
          ),
      )}

      {findings.length === 0 && !missing && (
        <p className="font-semibold">
          ✓ Nothing to fix: the tests pass, the targets are met and nothing risky stands out.
        </p>
      )}
      {findings.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={`${button} border-ink font-semibold`}
              disabled={asking}
              onClick={() => void ask(findings)}
            >
              Explain with {provider.name}
            </button>
            {asking && (
              <>
                <span role="status" className="text-muted">
                  {provider.name} is thinking… The first answer takes longer.
                </span>
                <button type="button" className={button} onClick={stop}>
                  Stop
                </button>
              </>
            )}
          </div>
          {failure && (
            <p role="alert" className="text-fail">
              ⚠ {failure}
            </p>
          )}
          <ol className="flex flex-col gap-2" data-testid="findings">
            {findings.map((finding, i) => (
              <Item
                key={`${finding.title}${finding.detail}`}
                finding={finding}
                explanation={current ? explanations?.[i] : null}
              />
            ))}
          </ol>
          {current && explanations && findings.length > MAX_EXPLAINED && (
            <p className="text-xs text-muted">
              {provider.name} explains the first {MAX_EXPLAINED}. Fix those, then ask again.
            </p>
          )}
        </>
      )}
    </div>
  )
}

function Item({
  finding: { level, title, detail },
  explanation,
}: {
  finding: Finding
  explanation?: Explanation | null
}) {
  const problem = level === 'problem'

  return (
    <li className="flex flex-col gap-1 rounded-md border border-line p-2">
      <p className="font-semibold">
        <span className={problem ? 'text-fail' : 'text-warn'}>
          {problem ? '⚠ Problem' : '▲ Could be better'}
        </span>{' '}
        {title}
      </p>
      <p>{detail}</p>
      {explanation && (
        <div className="mt-1 flex flex-col gap-1 border-t border-line pt-1.5">
          <p>
            <span className="text-muted">Why it matters ({provider.name}): </span>
            {explanation.why}
          </p>
          <p>
            <span className="text-muted">Hint: </span>
            {explanation.hint}
          </p>
        </div>
      )}
    </li>
  )
}
