// What every lab screen shares: the explanation on the left, and the code, its
// Run button and the tests on the right.
import { IconPlayerPlayFilled } from '@tabler/icons-react'
import { useEffect, type ReactNode } from 'react'
import type { LabId } from '../../engine/labs/index.ts'
import { useLabSlot, useLabStore } from '../../store/labStore.ts'
import { useLanguageStore } from '../../store/languageStore.ts'
import { pythonName } from '../codeNames.ts'
import { run as runButton } from '../buttons.ts'
import { PlainEditor } from '../editor/PlainEditor.tsx'
import { LanguageSelect } from '../LanguageSelect.tsx'

const saveLabels = { saved: 'Saved', saving: 'Saving…', off: 'Not saved' }

interface Props {
  id: LabId
  title: string
  /** The function to write, as it is called in JavaScript. */
  signature: string
  /** The explanation and the picture. */
  children: ReactNode
}

/** A function's name in the text, written for the language now picked. */
export function FunctionName({ children }: { children: string }) {
  const language = useLanguageStore((state) => state.preferred)
  return <code>{language === 'python' ? pythonName(children) : children}</code>
}

function Results({ id }: { id: LabId }) {
  const { last, code, running } = useLabSlot(id)

  return (
    <div
      aria-live="polite"
      data-testid="lab-results"
      className="relative max-h-1/2 shrink-0 overflow-y-auto border-t border-line p-3 text-sm"
    >
      {running && <p>Running…</p>}
      {!running && !last && <p className="text-muted">Run your code to test it.</p>}
      {!running && last && last.code !== code && (
        <p className="mb-2 text-warn">⚠ Your code has changed since this run.</p>
      )}
      {!running && last?.kind === 'error' && (
        <p className="text-fail">
          ✗ {last.error.line ? `Line ${last.error.line}: ` : ''}
          {last.error.message}
        </p>
      )}
      {!running && last?.kind === 'stopped' && <p className="text-fail">✗ {last.why}</p>}
      {!running && last?.kind === 'judged' && (
        <>
          <p className="mb-2 font-semibold">
            {last.tests.filter((test) => test.passed).length} of {last.tests.length} tests pass
          </p>
          <ul className="flex flex-col gap-2">
            {last.tests.map((test) => (
              <li key={test.name} data-testid="lab-test">
                <span className={test.passed ? 'text-pass' : 'text-fail'}>
                  {test.passed ? '✓ Passes' : '✗ Fails'}
                </span>{' '}
                <strong>{test.name}</strong>
                <p className="text-muted">{test.detail}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

export function LabFrame({ id, title, signature, children }: Props) {
  const { code, saveState, running } = useLabSlot(id)
  const language = useLanguageStore((state) => state.preferred)
  const { load, setCode, run } = useLabStore.getState()
  const written = language === 'python' ? pythonName(signature) : signature
  const name = written.slice(0, written.indexOf('('))

  useEffect(() => {
    void load(id, language)
  }, [load, id, language])

  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
      <section
        aria-labelledby="lab-title"
        className="relative flex shrink-0 flex-col gap-3 p-4 text-sm lg:w-1/2 lg:overflow-y-auto"
      >
        <h2 id="lab-title" className="text-lg font-semibold">
          {title}
        </h2>
        {children}
      </section>

      <section
        aria-label="Your code"
        className="flex shrink-0 flex-col border-t border-line bg-surface lg:w-1/2 lg:shrink lg:border-t-0 lg:border-l"
      >
        <div className="flex items-center gap-3 border-b border-line px-3 py-2 text-sm">
          <code className="min-w-0 truncate">{written}</code>
          <span role="status" className="ml-auto text-xs whitespace-nowrap text-muted">
            {saveState === 'off'
              ? 'Not saved: this browser won’t store data'
              : saveLabels[saveState]}
          </span>
          <LanguageSelect value={language} onChange={useLanguageStore.getState().prefer} />
          <button
            type="button"
            className={runButton}
            disabled={running || code === null}
            onClick={() => void run(id, language)}
          >
            <IconPlayerPlayFilled size={14} aria-hidden="true" />
            Run
          </button>
        </div>
        <div className="h-72 lg:h-auto lg:min-h-0 lg:flex-1">
          {code !== null && (
            <PlainEditor
              key={`${id}:${language}`}
              language={language}
              label={`Code for ${name}`}
              value={code}
              onChange={(next) => setCode(id, language, next)}
            />
          )}
        </div>
        <Results id={id} />
      </section>
    </div>
  )
}
