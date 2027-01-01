import { useDesignStore } from '../../store/designStore.ts'
import { useDockStore } from '../../store/dockStore.ts'
import { useRunStore } from '../../store/runStore.ts'
import { CodePanel } from './CodePanel.tsx'
import { LoadPanel } from './LoadPanel.tsx'
import { TestPanel } from './TestPanel.tsx'

/** On the blank canvas the tests are the requests the learner writes. */
const tabsFor = (blank: boolean) =>
  [
    { id: 'code', label: 'Code' },
    { id: 'tests', label: blank ? 'Requests' : 'Tests' },
    { id: 'load', label: 'Load' },
  ] as const

const button = 'cursor-pointer rounded-md border px-2.5 py-1 text-sm hover:bg-page'

export function Dock() {
  const tab = useDockStore((state) => state.tab)
  const open = useDockStore((state) => state.open)
  const running = useRunStore((state) => state.running)
  const blank = useDesignStore((state) => state.project.scenarioId === 'blank')
  const { show, toggle, openTests } = useDockStore.getState()

  return (
    <section
      aria-label="Code and tests"
      // Charts need more room than code.
      className={`flex shrink-0 flex-col border-t border-line bg-surface ${
        open ? `min-h-56 ${tab === 'load' ? 'h-[60%]' : 'h-[45%]'}` : ''
      }`}
    >
      <div className="flex items-center gap-1.5 border-b border-line px-2 py-1">
        {tabsFor(blank).map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={open && tab === id}
            className={`${button} ${open && tab === id ? 'border-ink font-semibold' : 'border-transparent'}`}
            onClick={() => {
              show(id)
              if (!open) toggle()
            }}
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          className={`${button} ml-auto border-ink font-semibold whitespace-nowrap disabled:opacity-40`}
          disabled={running}
          onClick={() => {
            openTests()
            void useRunStore.getState().run()
          }}
        >
          {running ? 'Running…' : blank ? '▶ Run requests' : '▶ Run tests'}
        </button>
        <button type="button" className={`${button} border-line`} aria-expanded={open} onClick={toggle}>
          {open ? 'Hide' : 'Show'}
        </button>
      </div>
      {/* Positioned, so hidden captions scroll in here and don't stretch the page. */}
      {open && (
        <div className="relative min-h-0 flex-1 overflow-auto">
          {tab === 'code' && <CodePanel />}
          {tab === 'tests' && <TestPanel />}
          {tab === 'load' && <LoadPanel />}
        </div>
      )}
    </section>
  )
}
