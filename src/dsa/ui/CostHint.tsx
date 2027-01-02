// A small card beside a block: the time of each thing it does, the space it
// takes, and why. It shows on hover, and when reached with the keyboard.
import { useId, useState, type ReactNode, type SyntheticEvent } from 'react'
import { createPortal } from 'react-dom'
import { blockTypes } from '../engine/blocks.ts'
import { blockCosts } from '../engine/complexity.ts'
import type { BlockKind } from '../engine/types.ts'

const WIDTH = 288
const GAP = 8

/** Beside what it is about, on the side and from the end that has room. */
function place(about: DOMRect) {
  const right = about.right + GAP
  const left = right + WIDTH > window.innerWidth ? about.left - GAP - WIDTH : right
  return about.top > window.innerHeight / 2
    ? { left, bottom: window.innerHeight - about.bottom }
    : { left, top: about.top }
}

function Card({ kind, id, about }: { kind: BlockKind; id: string; about: DOMRect }) {
  const { label, help } = blockTypes[kind]
  const { space, how, operations } = blockCosts[kind]

  return (
    <div
      id={id}
      role="tooltip"
      data-testid="cost-card"
      className="pointer-events-none fixed z-50 flex flex-col gap-2 rounded-lg border border-line bg-surface p-3 text-left text-xs text-ink shadow-lg"
      style={{ width: WIDTH, ...place(about) }}
    >
      <div>
        <p className="text-sm font-semibold">{label}</p>
        <p className="text-muted">{help}</p>
      </div>
      {operations.length > 0 && (
        <div className="flex flex-col gap-1">
          <p className="font-semibold">Time</p>
          {operations.map((operation) => (
            <div key={operation.method}>
              <p className="flex justify-between gap-2">
                <code className="font-mono">{operation.call}</code>
                <span className="shrink-0 font-semibold">{operation.time}</span>
              </p>
              <p className="text-muted">{operation.how}</p>
            </div>
          ))}
        </div>
      )}
      <div>
        <p className="flex justify-between gap-2 font-semibold">
          <span>Space</span>
          <span>{space}</span>
        </p>
        <p className="text-muted">{how}</p>
      </div>
    </div>
  )
}

/** Wraps a button, which gets the card while pointed at or focused. */
export function CostHint({
  kind,
  className,
  children,
}: {
  kind: BlockKind
  className?: string
  children: (describedBy: string | undefined) => ReactNode
}) {
  const id = useId()
  const [about, setAbout] = useState<DOMRect | null>(null)
  const show = (event: SyntheticEvent<HTMLElement>) =>
    setAbout(event.currentTarget.getBoundingClientRect())
  const hide = () => setAbout(null)

  return (
    <div
      className={className}
      onPointerEnter={show}
      onPointerLeave={hide}
      // A click focuses too, and should not bring the card back.
      onFocus={(event) => event.target.matches(':focus-visible') && show(event)}
      onBlur={hide}
      onClick={hide}
      onDragStart={hide}
      onKeyDown={(event) => event.key === 'Escape' && hide()}
    >
      {children(about ? id : undefined)}
      {about && createPortal(<Card kind={kind} id={id} about={about} />, document.body)}
    </div>
  )
}
