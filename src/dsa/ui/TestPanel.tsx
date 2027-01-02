// The test cases: values for Input, what should reach Output, and pass or fail.
import { IconX } from '@tabler/icons-react'
import { good, iconButton, run as runButton } from '../../ui/buttons.ts'
import { testEnds } from '../engine/check.ts'
import { MAX_TESTS } from '../engine/schema.ts'
import type { TestCase, TestResult } from '../engine/types.ts'
import { useDsaStore } from '../store/dsaStore.ts'
import { errorText } from '../store/playStore.ts'
import { useTestStore } from '../store/testStore.ts'

const NONE: TestCase[] = []

function whyNot(result: TestResult) {
  if (result.error) return errorText(result.error)
  if (result.stopped) return 'It did not stop. Is there a loop that never ends?'
  return `Output was: ${result.got.join(', ') || 'nothing'}`
}

function Field({
  label,
  name,
  value,
  onChange,
}: {
  label: string
  name: string
  value: string
  onChange: (value: string) => void
}) {
  return (
    <label className="flex flex-col gap-0.5 text-xs text-muted">
      {label}
      <input
        aria-label={name}
        className="rounded-md border border-line bg-page px-2 py-1 font-mono text-sm text-ink"
        value={value}
        spellCheck={false}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

export function TestPanel() {
  const design = useDsaStore((state) => state.design)
  const results = useTestStore((state) => state.results)
  const running = useTestStore((state) => state.running)
  const problem = useTestStore((state) => state.problem)
  const tests = design.tests ?? NONE
  const { setTests } = useDsaStore.getState()
  const passed = results?.filter((result) => result.passed).length
  const change = (at: number, part: Partial<TestCase>) =>
    setTests(tests.map((test, other) => (other === at ? { ...test, ...part } : test)))

  return (
    <>
      <p className="text-sm text-muted">
        Each test puts its values in Input and checks what reaches Output, in that order.
      </p>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <button
          type="button"
          className={runButton}
          disabled={running || !tests.length}
          onClick={() => void useTestStore.getState().run()}
        >
          {running ? 'Running…' : 'Run tests'}
        </button>
        <button
          type="button"
          className={good}
          disabled={tests.length >= MAX_TESTS}
          onClick={() =>
            setTests([...tests, { input: testEnds(design).input?.setting ?? '', expect: '' }])
          }
        >
          Add a test
        </button>
        <span role="status" data-testid="test-summary" className="font-semibold">
          {results && `${passed} of ${results.length} pass`}
        </span>
      </div>
      {problem && (
        <p role="alert" className="text-sm text-fail">
          {problem}
        </p>
      )}
      {tests.length === 0 && <p className="text-sm">No tests yet. Add one, or load an example.</p>}
      <ol className="flex flex-col gap-2">
        {tests.map((test, at) => {
          const result = results?.[at]
          const border = !result ? 'border-line' : result.passed ? 'border-go' : 'border-fail'
          return (
            <li
              key={at}
              data-testid="test-case"
              className={`flex flex-col gap-1.5 rounded-md border p-2 ${border}`}
            >
              <div className="flex items-center gap-2 text-sm">
                <span className="font-medium">Test {at + 1}</span>
                {result && (
                  <span className={result.passed ? 'text-tab-tests' : 'text-fail'}>
                    {result.passed ? '✓ Pass' : '✗ Fail'}
                  </span>
                )}
                <button
                  type="button"
                  className={`${iconButton} ml-auto`}
                  aria-label={`Remove test ${at + 1}`}
                  title="Remove"
                  onClick={() => setTests(tests.filter((_, other) => other !== at))}
                >
                  <IconX size={16} aria-hidden="true" />
                </button>
              </div>
              <Field
                label="Input"
                name={`Input of test ${at + 1}`}
                value={test.input}
                onChange={(input) => change(at, { input })}
              />
              <Field
                label="Output should be"
                name={`Output of test ${at + 1}`}
                value={test.expect}
                onChange={(expect) => change(at, { expect })}
              />
              {result && !result.passed && (
                <p className="font-mono text-xs break-words text-fail">{whyNot(result)}</p>
              )}
            </li>
          )
        })}
      </ol>
    </>
  )
}
