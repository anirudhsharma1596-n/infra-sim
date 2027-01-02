// Data on the canvas is shown short. Pointing at it, or reaching it with the
// keyboard, opens all of it, at a size to read however far out the canvas is
// zoomed. Playing waits while it is open.
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type SyntheticEvent,
} from 'react'
import { createPortal } from 'react-dom'
import { useTraceStore } from '../../store/traceStore.ts'
import { cutNote, readable } from '../moveWords.ts'

export interface Peek {
  title: string
  data: string
  /** An answer that isn't a yes. */
  bad: boolean
}

/** The gap kept to the edges of the window. */
const MARGIN = 8

const within = (at: number, most: number) => Math.max(MARGIN, Math.min(at, most - MARGIN))

/** Nothing done to the open data is meant for the canvas under it. */
const stop = (event: SyntheticEvent) => event.stopPropagation()

/**
 * What to put on the short form of some data, and the whole of it while that is
 * open.
 */
export function usePeek(peek: Peek | undefined) {
  /** Where the short form was when it was opened, and what it held. */
  const [opened, setOpened] = useState<{ at: DOMRect; of: Peek } | null>(null)
  const card = useRef<HTMLDivElement>(null)
  // Another move's data is not what was opened.
  const open = opened !== null && opened.of === peek

  // It opens over the short form, so that the pointer is on it, and on screen.
  useLayoutEffect(() => {
    const element = card.current
    if (!element || !opened) return
    const { at } = opened
    element.style.minWidth = `${at.width + MARGIN}px`
    const { width, height } = element.getBoundingClientRect()
    element.style.left = `${within(at.left + at.width / 2 - width / 2, window.innerWidth - width)}px`
    element.style.top = `${within(at.top - 4, window.innerHeight - height)}px`
  }, [opened])

  useEffect(() => {
    if (!open) return
    const { hold } = useTraceStore.getState()
    hold(true)
    // Wherever the pointer was when it opened, being off it closes it.
    const away = (event: PointerEvent) => {
      if (!card.current?.contains(event.target as Node)) setOpened(null)
    }
    window.addEventListener('pointermove', away)
    window.addEventListener('pointerdown', away)
    return () => {
      hold(false)
      window.removeEventListener('pointermove', away)
      window.removeEventListener('pointerdown', away)
    }
  }, [open])

  const show = ({ currentTarget }: SyntheticEvent) => {
    if (peek) setOpened({ at: currentTarget.getBoundingClientRect(), of: peek })
  }
  const trigger = peek && {
    tabIndex: 0,
    onPointerEnter: show,
    onFocus: show,
    onBlur: () => setOpened(null),
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpened(null)
    },
  }

  const whole =
    open &&
    createPortal(
      <div
        ref={card}
        role="tooltip"
        onClick={stop}
        onDoubleClick={stop}
        className={`fixed z-50 flex max-h-[min(60vh,24rem)] w-max max-w-96 min-w-48 flex-col gap-1 overflow-auto overscroll-contain rounded-lg border-2 bg-surface p-2 text-xs text-ink shadow-xl ${
          peek!.bad ? 'border-fail' : 'border-flow'
        }`}
      >
        <span className="font-semibold">{peek!.title}</span>
        <pre className="font-mono break-words whitespace-pre-wrap">{readable(peek!.data)}</pre>
        {cutNote(peek!.data) && <span className="text-muted">{cutNote(peek!.data)}</span>}
      </div>,
      document.body,
    )

  return { trigger, whole }
}
