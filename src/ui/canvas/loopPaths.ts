// The shape of each arrow inside an Agent Loop. Boxes are stacked, with their
// numbers on the left: the way in and out runs down that side, a box leads to the
// one below it, and an arrow that has to pass a box goes round on the right.
import type { ArrowKind } from '../../engine/flow.ts'

export interface Box {
  id: string
  x: number
  y: number
  width: number
  height: number
  /** An Agent Loop, which a message enters by the dot on its left. */
  loop: boolean
}

/** Which side of the arrow has room for words about what is on it. */
export type Side = 'above' | 'on' | 'left' | 'right'

export interface Shape {
  path: string
  side: Side
  /** Where a few words about the arrow go, if it needs any. */
  label?: { x: number; y: number }
}

const door = (box: Box) => ({ x: box.x, y: box.y + box.height / 2 })
const middle = (box: Box) => box.x + box.width / 2
const bottom = (box: Box) => box.y + box.height
/** How far from a box's top and bottom an arrow going round leaves and arrives. */
const CORNER = 18

/** Whether another box lies between these two, one above the other. */
const passes = (from: Box, to: Box, others: readonly Box[]) =>
  others.some(
    (box) =>
      box.id !== from.id &&
      box.id !== to.id &&
      box.y >= bottom(from) - 1 &&
      bottom(box) <= to.y + 1 &&
      box.x < Math.max(middle(from), middle(to)) &&
      box.x + box.width > Math.min(middle(from), middle(to)),
  )

export function arrowShape(kind: ArrowKind, from: Box, to: Box, others: readonly Box[]): Shape {
  if (kind === 'in') {
    const a = door(from)
    if (to.loop) {
      const b = door(to)
      const path = `M ${a.x},${a.y} C ${a.x + 24},${a.y} ${b.x - 24},${b.y} ${b.x},${b.y}`
      return { path, side: 'left' }
    }
    // Above the box's number and its dot.
    const y = to.y + 14
    const path = `M ${a.x},${a.y} C ${a.x + 18},${a.y} ${to.x - 30},${y} ${to.x},${y}`
    return { path, side: 'left' }
  }
  if (kind === 'out') {
    // Below the box's number and its dot.
    const y = bottom(from) - 12
    const b = door(to)
    const path = `M ${from.x},${y} C ${from.x - 30},${y} ${b.x + 18},${b.y} ${b.x},${b.y}`
    return { path, side: 'left' }
  }
  const below = to.y >= bottom(from)
  if (below && !passes(from, to, others)) {
    const pull = Math.max(10, (to.y - bottom(from)) / 2)
    return {
      path: `M ${middle(from)},${bottom(from)} C ${middle(from)},${bottom(from) + pull} ${middle(to)},${to.y - pull} ${middle(to)},${to.y}`,
      side: 'on',
    }
  }
  const start = { x: from.x + from.width, y: bottom(from) - CORNER }
  const end = { x: to.x + to.width, y: to.y + CORNER }
  // The way round again goes outside any other arrow on that side.
  const lane = Math.max(start.x, end.x) + (kind === 'again' ? 36 : 24)
  return {
    path: `M ${start.x},${start.y} C ${lane},${start.y} ${lane},${end.y} ${end.x},${end.y}`,
    side: 'right',
    // Halfway along, the curve is three quarters of the way out to the lane.
    label: { x: start.x + (lane - start.x) * 0.75, y: (start.y + end.y) / 2 },
  }
}
