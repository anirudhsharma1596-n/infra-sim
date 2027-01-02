// One tab of a panel: its icon has a colour of its own, and the chosen one is
// tinted with it and underlined.
import type { ReactNode } from 'react'

const tones = {
  chat: ['text-tab-chat', 'border-tab-chat bg-tab-chat/12 text-tab-chat'],
  code: ['text-tab-code', 'border-tab-code bg-tab-code/12 text-tab-code'],
  tests: ['text-tab-tests', 'border-tab-tests bg-tab-tests/12 text-tab-tests'],
  trace: ['text-tab-trace', 'border-tab-trace bg-tab-trace/12 text-tab-trace'],
  load: ['text-tab-load', 'border-tab-load bg-tab-load/12 text-tab-load'],
  coach: ['text-tab-coach', 'border-tab-coach bg-tab-coach/12 text-tab-coach'],
  goals: ['text-gold-ink', 'border-gold-ink bg-gold-ink/12 text-gold-ink'],
  help: ['text-tab-help', 'border-tab-help bg-tab-help/12 text-tab-help'],
  box: ['text-muted', 'border-ink bg-page text-ink'],
} as const

interface TabProps {
  tone: keyof typeof tones
  icon: ReactNode
  selected: boolean
  onClick: () => void
  /** Less space round it, where many tabs share a narrow panel. */
  tight?: boolean
  children: ReactNode
}

export function Tab({ tone, icon, selected, onClick, tight, children }: TabProps) {
  const [idle, chosen] = tones[tone]
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={`-mb-px flex min-w-0 cursor-pointer items-center rounded-t-lg border-b-2 py-1.5 text-sm focus-visible:outline-2 ${tight ? 'gap-1 px-1.5' : 'gap-1.5 px-2.5'} ${
        selected
          ? `font-semibold ${chosen}`
          : 'border-transparent text-muted hover:bg-page hover:text-ink'
      }`}
    >
      <span aria-hidden="true" className={`flex shrink-0 ${idle}`}>
        {icon}
      </span>
      <span className="truncate">{children}</span>
    </button>
  )
}
