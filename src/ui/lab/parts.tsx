// Small pieces the lab pictures share.
import type { ReactNode } from 'react'

const number = (value: number) => value.toLocaleString('en-US')

export function Heading({ children }: { children: ReactNode }) {
  return <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">{children}</h3>
}

interface Bar {
  label: string
  value: number
  /** What is written after the bar. */
  text?: string
  color?: string
}

/** One bar for each row, all on the same scale. The value is always written too. */
export function Bars({ rows, most, testId }: { rows: Bar[]; most?: number; testId?: string }) {
  const widest = most ?? Math.max(1, ...rows.map((row) => row.value))

  return (
    <ul className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-x-2 gap-y-1">
      {rows.map((row) => (
        <li key={row.label} className="contents" data-testid={testId}>
          <span className="truncate">{row.label}</span>
          <span className="h-3" aria-hidden="true">
            <span
              className="block h-full rounded-r"
              style={{
                width: `${Math.min(100, (row.value / widest) * 100)}%`,
                background: row.color ?? 'var(--series-1)',
              }}
            />
          </span>
          <span className="text-right tabular-nums">{row.text ?? number(row.value)}</span>
        </li>
      ))}
    </ul>
  )
}
