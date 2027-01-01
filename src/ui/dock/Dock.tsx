import { useDesignStore } from '../../store/designStore.ts'
import { useDockStore } from '../../store/dockStore.ts'
import { useRunStore } from '../../store/runStore.ts'
import { ChatPanel } from './ChatPanel.tsx'
import { CoachPanel } from './CoachPanel.tsx'
import { CodePanel } from './CodePanel.tsx'
import { LoadPanel } from './LoadPanel.tsx'
import { TestPanel } from './TestPanel.tsx'

/** On the blank canvas the tests are the requests the learner writes. */
const tabsFor = (scenarioId: string) => [
  // The chatbot is there to be talked to.
  ...(scenarioId === 'chatbot' ? [{ id: 'chat' as const, label: 'Chat' }] : []),
  { id: 'code' as const, label: 'Code' },
  { id: 'tests' as const, label: scenarioId === 'blank' ? 'Requests' : 'Tests' },
  { id: 'load' as const, label: 'Load' },
  { id: 'coach' as const, label: 'Coach' },
]

const button = 'cursor-pointer rounded-md border px-2.5 py-1 text-sm hover:bg-page'

export function Dock() {
  const tab = useDockStore((state) => state.tab)
  const open = useDockStore((state) => state.open)
  const running = useRunStore((state) => state.running)
  const scenarioId = useDesignStore((state) => state.project.scenarioId)
  const blank = scenarioId === 'blank'
  const { show, toggle, openTests } = useDockStore.getState()

  return (
    <section
      aria-label="Code and tests"
      // Charts, chats and findings need more room than code.
      className={`flex shrink-0 flex-col border-t border-line bg-surface ${
        open ? `min-h-56 ${tab === 'code' || tab === 'tests' ? 'h-[45%]' : 'h-[60%]'}` : ''
      }`}
    >
      <div className="flex flex-wrap items-center gap-1.5 border-b border-line px-2 py-1">
        {tabsFor(scenarioId).map(({ id, label }) => (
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
          {tab === 'chat' && <ChatPanel />}
          {tab === 'code' && <CodePanel />}
          {tab === 'tests' && <TestPanel />}
          {tab === 'load' && <LoadPanel />}
          {tab === 'coach' && <CoachPanel />}
        </div>
      )}
    </section>
  )
}
