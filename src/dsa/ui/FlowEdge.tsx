// The two kinds of wire. Values travel along one, with what each did written
// beside it. A dashed one says which block some code may call, and what it asked.
import {
  BaseEdge,
  EdgeLabelRenderer,
  useInternalNode,
  type EdgeProps,
  type InternalNode,
} from '@xyflow/react'
import { useEffect, useRef } from 'react'
import { usePlayStore } from '../store/playStore.ts'
import { curveOf, labelSpot, pathOf, pointOn, usesCurve, type Curve } from './curve.ts'

const placed = ({ x, y }: { x: number; y: number }) =>
  `translate(${x}px, ${y}px) translate(-50%, -50%)`

/** How far a label is pulled back so that it hangs on the asked side. */
const hang = { right: '0', on: '-50%', left: '-100%' }

/** The value on its way. It moves itself, without redrawing the canvas. */
function Token({ curve, value, ms }: { curve: Curve; value: string; ms: number }) {
  const dot = useRef<HTMLDivElement>(null)
  const way = useRef(curve)

  useEffect(() => {
    let frame = 0
    let begun: number | null = null
    const tick = (now: number) => {
      begun ??= now
      const along = Math.min(1, (now - begun) / ms)
      dot.current!.style.transform = placed(pointOn(way.current, along))
      if (along < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [ms])

  return (
    <div
      ref={dot}
      data-testid="token"
      className="absolute flex size-7 items-center justify-center overflow-hidden rounded-full border-2 border-surface bg-flow font-mono text-[11px] font-semibold text-page"
      style={{ transform: placed(curve[0]), zIndex: 1002 }}
    >
      {value.slice(0, 4)}
    </div>
  )
}

export function FlowEdge({ id, sourceX, sourceY, targetX, targetY, markerEnd }: EdgeProps) {
  const curve = curveOf({ x: sourceX, y: sourceY }, { x: targetX, y: targetY })
  const label = usePlayStore((play) => play.labels[id])
  const flying = usePlayStore((play) => (play.flying?.wire === id ? play.flying : null))
  const spot = labelSpot(curve)

  return (
    <>
      <BaseEdge id={id} path={pathOf(curve)} markerEnd={markerEnd} />
      <EdgeLabelRenderer>
        {label && (
          <div
            data-testid="wire-label"
            className="absolute w-max rounded-md border border-flow bg-surface px-1.5 py-0.5 font-mono text-[11px] font-semibold text-ink"
            style={{
              transform: `translate(${spot.x}px, ${spot.y}px) translate(${hang[spot.side]}, -50%)`,
              zIndex: 1001,
            }}
          >
            {label.map((line, at) => (
              <span key={at} className="block">
                {line}
              </span>
            ))}
          </div>
        )}
        {flying && <Token key={flying.count} curve={curve} value={flying.value} ms={flying.ms} />}
      </EdgeLabelRenderer>
    </>
  )
}

const boxOf = (node: InternalNode) => ({
  ...node.internals.positionAbsolute,
  width: node.measured.width ?? 0,
  height: node.measured.height ?? 0,
})

export function UsesEdge({ id, source, target, markerEnd }: EdgeProps) {
  const code = useInternalNode(source)
  const data = useInternalNode(target)
  const said = usePlayStore((play) => play.labels[id])
  const calling = usePlayStore((play) => play.active === source && play.called.includes(target))
  if (!code || !data) return null
  const curve = usesCurve(boxOf(code), boxOf(data))

  return (
    <>
      <BaseEdge
        id={id}
        path={pathOf(curve)}
        markerEnd={markerEnd}
        style={{
          strokeDasharray: '6 5',
          ...(calling && { stroke: 'var(--flow)', strokeWidth: 2 }),
        }}
      />
      <EdgeLabelRenderer>
        <div
          data-testid="uses-label"
          className={`absolute w-max rounded-md border bg-surface px-1.5 py-0.5 font-mono text-[11px] ${
            said ? 'border-flow font-semibold text-ink' : 'border-line text-muted'
          }`}
          style={{ transform: placed(pointOn(curve, 0.5)), zIndex: 1001 }}
        >
          {/* Until it has been asked anything, the name the code calls it by. */}
          {(said ?? [target]).map((line, at) => (
            <span key={at} className="block">
              {line}
            </span>
          ))}
        </div>
      </EdgeLabelRenderer>
    </>
  )
}
