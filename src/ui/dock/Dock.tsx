import {
  IconBulb,
  IconChecklist,
  IconChevronDown,
  IconChevronUp,
  IconCode,
  IconGauge,
  IconMessageCircle,
  IconPlayerPlayFilled,
  IconRoute,
} from '@tabler/icons-react'
import { useRef } from 'react'
import { useDesignStore } from '../../store/designStore.ts'
import { useDockStore } from '../../store/dockStore.ts'
import { useLayoutStore } from '../../store/layoutStore.ts'
import { useRunStore } from '../../store/runStore.ts'
import { iconButton, run } from '../buttons.ts'
import { Resizer } from '../Resizer.tsx'
import { Tab } from '../Tab.tsx'
import { ChatPanel } from './ChatPanel.tsx'
import { CoachPanel } from './CoachPanel.tsx'
import { CodePanel } from './CodePanel.tsx'
import { LoadPanel } from './LoadPanel.tsx'
import { TestPanel } from './TestPanel.tsx'
import { TracePanel } from './TracePanel.tsx'

/** On the blank canvas the tests are the requests the learner writes. */
const tabsFor = (scenarioId: string) => [
  // The chatbot is there to be talked to.
  ...(scenarioId === 'chatbot'
    ? [{ id: 'chat' as const, label: 'Chat', Icon: IconMessageCircle }]
    : []),
  { id: 'code' as const, label: 'Code', Icon: IconCode },
  {
    id: 'tests' as const,
    label: scenarioId === 'blank' ? 'Requests' : 'Tests',
    Icon: IconChecklist,
  },
  { id: 'trace' as const, label: 'Trace', Icon: IconRoute },
  { id: 'load' as const, label: 'Load', Icon: IconGauge },
  { id: 'coach' as const, label: 'Coach', Icon: IconBulb },
]

/** The least height of the open panel, and what it leaves of the canvas. */
const LOWEST = 160
const CANVAS = 120

export function Dock() {
  const tab = useDockStore((state) => state.tab)
  const open = useDockStore((state) => state.open)
  const running = useRunStore((state) => state.running)
  const scenarioId = useDesignStore((state) => state.project.scenarioId)
  const blank = scenarioId === 'blank'
  const { show, toggle, openTests } = useDockStore.getState()
  const Chevron = open ? IconChevronDown : IconChevronUp
  const section = useRef<HTMLElement>(null)
  const height = useLayoutStore((state) => state.dockHeight)
  // Charts, chats and findings need more room than code, until a height is chosen.
  // A trace is played on the canvas, so it leaves that in view.
  const usual = tab === 'code' || tab === 'tests' || tab === 'trace' ? 'h-[45%]' : 'h-[60%]'

  return (
    <section
      ref={section}
      aria-label="Code and tests"
      style={open && height ? { height: `min(${height}px, calc(100% - ${CANVAS}px))` } : {}}
      className={`relative flex shrink-0 flex-col border-t border-line bg-surface ${
        open ? `min-h-40 ${height ? '' : usual}` : ''
      }`}
    >
      {open && (
        <Resizer
          edge="top"
          label="Height of the bottom panel"
          panel={section}
          min={LOWEST}
          max={() => Math.max(LOWEST, section.current!.parentElement!.clientHeight - CANVAS)}
          onResize={(dockHeight) => useLayoutStore.getState().resize({ dockHeight })}
        />
      )}
      <div className="flex flex-wrap items-end gap-1 border-b border-line px-2 pt-1">
        {tabsFor(scenarioId).map(({ id, label, Icon }) => (
          <Tab
            key={id}
            tone={id}
            icon={<Icon size={17} />}
            selected={open && tab === id}
            onClick={() => {
              show(id)
              if (!open) toggle()
            }}
          >
            {label}
          </Tab>
        ))}
        <div className="ml-auto flex items-center gap-1.5 pb-1">
          <button
            type="button"
            className={`${run} text-sm`}
            disabled={running}
            onClick={() => {
              openTests()
              void useRunStore.getState().run()
            }}
          >
            <IconPlayerPlayFilled size={14} aria-hidden="true" />
            {running ? 'Running…' : blank ? 'Run requests' : 'Run tests'}
          </button>
          <button
            type="button"
            className={iconButton}
            aria-label={open ? 'Hide' : 'Show'}
            title={open ? 'Hide this panel' : 'Show this panel'}
            aria-expanded={open}
            onClick={toggle}
          >
            <Chevron size={18} aria-hidden="true" />
          </button>
        </div>
      </div>
      {/* Positioned, so hidden captions scroll in here and don't stretch the page. */}
      {open && (
        <div className="relative min-h-0 flex-1 overflow-auto">
          {tab === 'chat' && <ChatPanel />}
          {tab === 'code' && <CodePanel />}
          {tab === 'tests' && <TestPanel />}
          {tab === 'trace' && <TracePanel />}
          {tab === 'load' && <LoadPanel />}
          {tab === 'coach' && <CoachPanel />}
        </div>
      )}
    </section>
  )
}
