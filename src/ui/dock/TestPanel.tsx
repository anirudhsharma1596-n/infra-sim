import { IconRoute } from '@tabler/icons-react'
import { designOf } from '../../engine/logic/job.ts'
import {
  describeAnswers,
  describeApprovals,
  describeChecks,
  describeChoices,
  describePath,
  describeTries,
} from '../../engine/logic/path.ts'
import type { ScenarioTest } from '../../engine/logic/types.ts'
import { handoffsOf } from '../../engine/loop.ts'
import { scenarioOf } from '../../scenarios/index.ts'
import { useDesignStore } from '../../store/designStore.ts'
import { useDockStore } from '../../store/dockStore.ts'
import { useRunStore, type TestResult } from '../../store/runStore.ts'
import { designSignature } from '../../store/signature.ts'
import { useTraceStore } from '../../store/traceStore.ts'
import { TestCharges } from './Charges.tsx'
import { RequestEditor } from './RequestEditor.tsx'
import { Review } from './Review.tsx'
import { button } from '../buttons.ts'

export function TestPanel() {
  const { running, results, failure, ranSignature } = useRunStore()
  const project = useDesignStore((state) => state.project)
  const stale = results !== null && ranSignature !== designSignature(project)
  const blank = project.scenarioId === 'blank'
  const scenario = scenarioOf(project)
  const { tests } = scenario
  // Unless a test says what the payment provider does, it is written for one
  // that takes every payment.
  const unsteady =
    tests.some((test) => !test.provider) &&
    designOf(project, scenario).nodes.some((node) => node.type === 'payment' && node.options)

  let summary = blank
    ? 'Run the requests to see what your design answers.'
    : 'Run the tests to check your design.'
  if (running) summary = 'Running…'
  else if (results) {
    summary = `${results.filter((result) => result.passed).length} of ${results.length} passed`
    if (stale) summary += '. The design has changed since, so run again.'
  }

  return (
    <div className="flex flex-col gap-2 p-3 text-sm">
      <Review />
      {/* On the blank canvas, what is sent sits beside what came back. */}
      <div className={blank ? 'grid items-start gap-4 xl:grid-cols-2' : 'contents'}>
        {blank && <RequestEditor />}
        <div className={blank ? 'flex min-w-0 flex-col gap-2' : 'contents'}>
          {failure && (
            <p role="alert" className="rounded-md border border-fail px-2 py-1.5">
              <span aria-hidden="true">⚠ </span>
              {failure}
            </p>
          )}
          <p aria-live="polite" className="font-medium">
            {summary}
          </p>
          {unsteady && !blank && (
            <p className="text-xs text-muted">
              <span aria-hidden="true">▲ </span>The payment provider is set to decline, fail or
              lose answers, so the tests may come out differently.
            </p>
          )}
          <ol className="flex flex-col gap-1.5">
            {tests.map((test, index) => (
              <TestRow
                key={test.id}
                test={test}
                number={index + 1}
                result={results?.[index]}
                showAnswer={blank}
              />
            ))}
          </ol>
        </div>
      </div>
    </div>
  )
}

interface TestRowProps {
  test: ScenarioTest
  number: number
  result: TestResult | undefined
  /** On the blank canvas, what came back is the point. */
  showAnswer: boolean
}

/** The body of a response, short enough to sit in a row. */
function answerText(body: unknown): string {
  const text = typeof body === 'string' ? body : JSON.stringify(body ?? null)
  return text.length > 300 ? `${text.slice(0, 300)}…` : text
}

function TestRow({ test, number, result, showAnswer }: TestRowProps) {
  const error = result?.run.error
  const nodes = useDesignStore((state) => state.project.nodes)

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
          {result.run.others && (
            <p data-testid="together">
              Sent {result.run.others.length + 1} at the same moment:{' '}
              {describeAnswers([result.run, ...result.run.others])}.
            </p>
          )}
          {showAnswer && result.run.response && (
            <p className="text-xs break-all">
              Answer: {result.run.response.status} <code>{answerText(result.run.response.body)}</code>
            </p>
          )}
          {showAnswer && result.run.later && (
            <p className="text-xs break-all">
              After the person answered: {result.run.later.status}{' '}
              <code>{answerText(result.run.later.body)}</code>
            </p>
          )}
          <p className="text-xs text-muted">
            {result.run.others ? 'Path of the first' : 'Path'}:{' '}
            <code>{describePath(result.run.trace)}</code> · {result.run.timeMs} ms (estimate)
          </p>
          {[
            ...describeApprovals(result.run.trace),
            ...describeTries(result.run.trace),
            ...describeChoices(result.run.trace, handoffsOf(nodes)),
            ...describeChecks(result.run.trace),
          ].map((line) => (
            <p key={line} className="text-xs text-muted">
              {line}
            </p>
          ))}
          <TestCharges run={result.run} />
          {result.run.moves && (
            <button
              type="button"
              className={button}
              aria-label={`Trace ${number}. ${test.name}`}
              onClick={() => useTraceStore.getState().follow(number - 1)}
            >
              <IconRoute size={16} aria-hidden="true" />
              Trace
            </button>
          )}
        </div>
      )}
    </li>
  )
}
