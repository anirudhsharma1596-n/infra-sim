// The arrows that data travels along: the design's connections, and those an
// Agent Loop shows between its boxes. While a request is followed, what crosses
// is drawn moving along its arrow.
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  type Edge,
  type EdgeProps,
} from '@xyflow/react'
import { useEffect, useRef } from 'react'
import { NODE_HEIGHT } from '../../engine/size.ts'
import type { Side } from './loopPaths.ts'
import { usePeek, type Peek } from './usePeek.tsx'

/** What is crossing an arrow at this move. */
export interface Token {
  /** Which move, so that each one starts afresh. */
  key: string
  text: string
  /** All of it, to be opened. */
  peek: Peek
  /** An answer on its way back along the arrow. */
  back: boolean
  /** How long it takes to cross. */
  ms: number
}

export type WireEdge = Edge<{ token?: Token }, 'wire'>
export type PushWireEdge = Edge<{ token?: Token }, 'push'>
export type LoopEdge = Edge<
  { path: string; side: Side; label?: { x: number; y: number; text: string }; token?: Token },
  'loop'
>

/** How much of the arrow is covered, so what arrives doesn't hide the box. */
const REACH = 0.8

const placed = ({ x, y }: { x: number; y: number }, across = '-50%') =>
  `translate(${x}px, ${y}px) translate(${across}, -50%)`

/** Where the words sit beside the dot, so that they don't cover the boxes. */
function beside({ x, y }: { x: number; y: number }, side: Side) {
  // Connections run between the middles of boxes, so the words ride above them.
  if (side === 'above') return placed({ x, y: y - NODE_HEIGHT / 2 - 22 })
  if (side === 'left') return placed({ x: x - 10, y: y - 10 }, '-100%')
  if (side === 'right') return placed({ x: x + 10, y }, '0%')
  return placed({ x, y })
}

/** The data on its way. It moves itself, without redrawing the canvas. */
function Crossing({ path, token, side }: { path: string; token: Token; side: Side }) {
  const line = useRef<SVGPathElement>(null)
  const dot = useRef<HTMLDivElement>(null)
  const pill = useRef<HTMLDivElement>(null)
  const { trigger, whole } = usePeek(token.peek)
  const { bad } = token.peek

  useEffect(() => {
    let frame = 0
    let begun: number | null = null
    const tick = (now: number) => {
      begun ??= now
      const done = token.ms === 0 ? 1 : Math.min(1, (now - begun) / token.ms)
      const along = token.back ? 1 - done * REACH : done * REACH
      if (line.current && dot.current && pill.current) {
        const spot = line.current.getPointAtLength(line.current.getTotalLength() * along)
        dot.current.style.transform = placed(spot)
        dot.current.style.visibility = 'visible'
        pill.current.style.transform = beside(spot, side)
        pill.current.style.visibility = 'visible'
      }
      if (done < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [path, side, token.back, token.ms])

  return (
    <>
      <path ref={line} d={path} fill="none" stroke="none" />
      <EdgeLabelRenderer>
        <div
          ref={dot}
          className={`invisible absolute top-0 left-0 size-3 rounded-full ${
            bad ? 'bg-fail' : 'bg-flow'
          }`}
          style={{ zIndex: 1002 }}
        />
        <div
          ref={pill}
          data-testid="trace-token"
          {...trigger}
          className={`nopan nodrag pointer-events-auto invisible absolute top-0 left-0 w-max cursor-zoom-in rounded-full border-2 bg-surface px-2 py-0.5 font-mono text-[11px] font-semibold text-ink shadow-md ${
            bad ? 'border-fail' : 'border-flow'
          }`}
          style={{ zIndex: 1002 }}
        >
          {token.text}
        </div>
      </EdgeLabelRenderer>
      {whole}
    </>
  )
}

/** An arrow with whatever crosses it. It is lit while something does. */
export function Carrying({
  path,
  markerEnd,
  style,
  token,
  side,
}: Pick<EdgeProps, 'markerEnd' | 'style'> & { path: string; token?: Token; side: Side }) {
  const lit = token && { stroke: 'var(--flow)', strokeWidth: 2.5 }
  return (
    <>
      <BaseEdge path={path} markerEnd={markerEnd} style={{ ...style, ...lit }} />
      {token && <Crossing key={token.key} path={path} token={token} side={side} />}
    </>
  )
}

/** A connection that something is crossing. It looks like any other until then. */
export function Wire(props: EdgeProps<WireEdge>) {
  const [path] = getBezierPath(props)
  const { markerEnd, style, data } = props
  return (
    <Carrying path={path} markerEnd={markerEnd} style={style} token={data?.token} side="above" />
  )
}

/** An arrow inside an Agent Loop. Its shape is worked out from the boxes. */
export function InsideLoop({ data, markerEnd, style }: EdgeProps<LoopEdge>) {
  if (!data) return null
  const { path, side, label, token } = data
  return (
    <>
      <Carrying path={path} markerEnd={markerEnd} style={style} token={token} side={side} />
      {label && (
        <EdgeLabelRenderer>
          <span
            className="absolute top-0 left-0 rounded border border-line bg-surface px-1 text-[10px] text-muted"
            style={{ transform: placed(label) }}
          >
            {label.text}
          </span>
        </EdgeLabelRenderer>
      )}
    </>
  )
}
