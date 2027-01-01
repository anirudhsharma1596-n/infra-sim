// A handle on the edge of a panel, to drag it wider or taller. The arrow keys
// move it too, and a double click puts the usual size back.
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from 'react'

const STEP = 24

interface Props {
  /** The edge of the panel it sits on: "left" changes the width, "top" the height. */
  edge: 'left' | 'top'
  label: string
  panel: RefObject<HTMLElement | null>
  min: number
  max: () => number
  /** Null is the usual size. */
  onResize: (size: number | null) => void
}

export function Resizer({ edge, label, panel, min, max, onResize }: Props) {
  const across = edge === 'left'
  const measure = () => {
    const box = panel.current!.getBoundingClientRect()
    return across ? box.width : box.height
  }
  // For screen readers, which need to be told where the handle is.
  const [at, setAt] = useState({ now: min, max: min })
  const read = useRef(() => {})
  useEffect(() => {
    read.current = () => setAt({ now: Math.round(measure()), max: Math.round(max()) })
  })
  useEffect(() => {
    const observer = new ResizeObserver(() => read.current())
    observer.observe(panel.current!)
    return () => observer.disconnect()
  }, [panel])

  const to = (size: number) => onResize(Math.round(Math.max(min, Math.min(max(), size))))

  function drag(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return
    event.preventDefault()
    const handle = event.currentTarget
    const along = (point: { clientX: number; clientY: number }) =>
      across ? point.clientX : point.clientY
    const start = along(event)
    const from = measure()
    // The panel grows as the pointer moves left, or up.
    const move = (next: globalThis.PointerEvent) => to(from + start - along(next))
    const end = () => {
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('lostpointercapture', end)
    }
    handle.setPointerCapture(event.pointerId)
    handle.addEventListener('pointermove', move)
    handle.addEventListener('lostpointercapture', end)
  }

  function keys(event: KeyboardEvent) {
    const sizes: Record<string, () => number> = {
      [across ? 'ArrowLeft' : 'ArrowUp']: () => measure() + STEP,
      [across ? 'ArrowRight' : 'ArrowDown']: () => measure() - STEP,
      Home: () => min,
      End: max,
    }
    const size = sizes[event.key]
    if (!size) return
    event.preventDefault()
    to(size())
  }

  return (
    <div
      role="separator"
      aria-label={label}
      aria-orientation={across ? 'vertical' : 'horizontal'}
      aria-valuenow={at.now}
      aria-valuemin={min}
      aria-valuemax={at.max}
      tabIndex={0}
      title="Drag to resize. Double-click for the usual size."
      onPointerDown={drag}
      onKeyDown={keys}
      onDoubleClick={() => onResize(null)}
      className={`group absolute z-10 flex touch-none items-center justify-center outline-none hover:bg-primary/25 focus-visible:bg-primary/40 active:bg-primary/40 ${
        across ? 'inset-y-0 -left-1 w-2 cursor-col-resize' : 'inset-x-0 -top-1 h-2 cursor-row-resize'
      }`}
    >
      <span
        aria-hidden="true"
        className={`rounded-full bg-muted/50 group-hover:bg-primary group-focus-visible:bg-primary group-active:bg-primary ${
          across ? 'h-10 w-1' : 'h-1 w-10'
        }`}
      />
    </div>
  )
}
