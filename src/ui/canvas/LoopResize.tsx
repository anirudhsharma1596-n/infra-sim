// The corner an Agent Loop is dragged by. The arrow keys resize it too, and a
// double click, or Enter, goes back to fitting its boxes.
import { NodeResizeControl } from '@xyflow/react'
import type { KeyboardEvent } from 'react'
import { loopSize } from '../../engine/loop.ts'
import { useDesignStore } from '../../store/designStore.ts'

const STEP = 20
const ARROWS: Record<string, [number, number]> = {
  ArrowRight: [STEP, 0],
  ArrowLeft: [-STEP, 0],
  ArrowDown: [0, STEP],
  ArrowUp: [0, -STEP],
}

interface Props {
  id: string
  title: string
  /** As small as its boxes let it be. */
  min: { width: number; height: number }
}

export function LoopResize({ id, title, min }: Props) {
  const resize = useDesignStore((state) => state.resize)
  const fit = () => resize(id, null, false)

  const onKeyDown = (event: KeyboardEvent) => {
    const arrow = ARROWS[event.key]
    if (!arrow && event.key !== 'Enter') return
    // Or the arrows would move the loop.
    event.preventDefault()
    event.stopPropagation()
    if (!arrow) return fit()
    const { width, height } = loopSize(useDesignStore.getState().project.nodes, id)
    resize(id, { width: width + arrow[0], height: height + arrow[1] }, false)
  }

  return (
    <NodeResizeControl
      position="bottom-right"
      minWidth={min.width}
      minHeight={min.height}
      // Inside the corner, where the library would centre it on the point itself.
      className="nopan size-5! origin-bottom-right -translate-x-full! -translate-y-full! border-0! bg-transparent!"
      onResize={(_, size) => resize(id, size, true)}
      onResizeEnd={(_, size) => resize(id, size, false)}
    >
      <button
        type="button"
        aria-label={`Resize ${title}`}
        title="Drag to resize. Double click to fit its boxes."
        className="flex size-full cursor-nwse-resize items-end justify-end rounded-br-lg p-1 text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
        // A click here isn't a pick of the loop, which would change the panel below.
        onClick={(event) => event.stopPropagation()}
        onDoubleClick={(event) => {
          event.stopPropagation()
          fit()
        }}
        onKeyDown={onKeyDown}
      >
        <svg aria-hidden="true" viewBox="0 0 10 10" className="size-2.5">
          <path
            d="M9 1 1 9M9 5.5 5.5 9"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            fill="none"
          />
        </svg>
      </button>
    </NodeResizeControl>
  )
}
