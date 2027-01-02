import type { EdgeProps } from '@xyflow/react'
import { NODE_HEIGHT } from '../../engine/design.ts'
import { Carrying, type PushWireEdge } from './TracedEdges.tsx'

/**
 * A server sending to users. It points the opposite way to the arrow that brought
 * the request, so it is drawn under the boxes, clear of it.
 */
export function PushEdge(props: EdgeProps<PushWireEdge>) {
  const { sourceX, sourceY, targetX, targetY, markerEnd, style, data } = props
  const drop = NODE_HEIGHT * 1.4
  const bend = 70
  const path = `M ${sourceX},${sourceY} C ${sourceX + bend},${sourceY + drop} ${targetX - bend},${targetY + drop} ${targetX},${targetY}`
  return (
    <Carrying path={path} markerEnd={markerEnd} style={style} token={data?.token} side="on" />
  )
}
