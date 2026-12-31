import { describePath } from '../../engine/logic/path.ts'
import type { ScenarioTest } from '../../engine/logic/types.ts'
import { streaming } from '../../scenarios/streaming/index.ts'
import { useDesignStore } from '../../store/designStore.ts'
import { useDockStore } from '../../store/dockStore.ts'
import { useRunStore, type TestResult } from '../../store/runStore.ts'
import { designSignature } from '../../store/signature.ts'
import { Review } from './Review.tsx'
import { button } from './styles.ts'

export function TestPanel() {
  const { running, results, failure, ranSignature } = useRunStore()
  const project = useDesignStore((state) => state.project)
  const stale = results !== null && ranSignature !== designSignature(project)

  let summary = 'Run the tests to check your design.'
  if (running) summary = 'Running…'
  else if (results) {
    summary = `${results.filter((result) => result.passed).length} of ${results.length} passed`
    if (stale) summary += '. The design has changed since, so run again.'
  }

  return (
    <div className="flex flex-col gap-2 p-3 text-sm">
      <Review />
      {failure && (
        <p role="alert" className="rounded-md border border-fail px-2 py-1.5">
          <span aria-hidden="true">⚠ </span>
          {failure}
        </p>
      )}
      <p aria-live="polite" className="font-medium">
        {summary}
      </p>
      <ol className="flex flex-col gap-1.5">
        {streaming.tests.map((test, index) => (
          <TestRow key={test.id} test={test} number={index + 1} result={results?.[index]} />
        ))}
      </ol>
    </div>
  )
}

interface TestRowProps {
  test: ScenarioTest
  number: number
  result: TestResult | undefined
}

function TestRow({ test, number, result }: TestRowProps) {
  const error = result?.run.error

  return (
    <li data-testid={`test-${test.id}`} className="rounded-md border border-line px-2.5 py-1.5">
      <div className="flex flex-wrap items-baseline gap-x-2">
        {/* Words and a mark, so the result doesn't depend on colour. */}
        {result ? (
          <span className={`font-semibold ${result.passed ? 'text-pass' : 'text-fail'}`}>
            {result.passed ? '✓ Passed' : '✗ Failed'}
          </span>
        ) : (
          <span className="text-muted">○ Not run</span>
        )}
        <span className="font-medium">
          {number}. {test.name}
        </span>
        <span className="text-muted">{test.expects}</span>
      </div>
      {result && (
        <div className="mt-1 flex flex-col items-start gap-1">
          {result.reason && <p>{result.reason}</p>}
          {error && error.line !== null && (
            <button
              type="button"
              className={button}
              onClick={() => useDockStore.getState().openCode(error.component, error.line!)}
            >
              Show {error.component}, line {error.line}
            </button>
          )}
          <p className="text-xs text-muted">
            Path: <code>{describePath(result.run.trace)}</code> · {result.run.timeMs} ms (estimate)
          </p>
        </div>
      )}
    </li>
  )
}
