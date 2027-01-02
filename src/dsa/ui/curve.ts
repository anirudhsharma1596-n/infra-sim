// The shape of a wire. Down is a plain curve. Up goes through the gap between two
// columns, or else round the side, so a loop doesn't run through the boxes.
export interface Point {
  x: number
  y: number
}

export type Curve = [Point, Point, Point, Point]

/** Whether a wire goes down, as most do, even only just. */
export const goesDown = (from: Point, to: Point) => to.y >= from.y - 8

/** Boxes this far apart across have room for a wire between them. */
const GUTTER = 220

export function curveOf(from: Point, to: Point): Curve {
  const across = Math.abs(to.x - from.x)
  if (goesDown(from, to)) {
    const half = Math.max(across > 20 ? 30 : 8, (to.y - from.y) / 2)
    return [from, { x: from.x, y: from.y + half }, { x: to.x, y: to.y - half }, to]
  }
  const x = across > GUTTER ? (from.x + to.x) / 2 : from.x >= to.x ? from.x + 210 : from.x - 210
  return [from, { x, y: from.y + 70 }, { x, y: to.y - 70 }, to]
}

/**
 * Where a wire's label goes, clear of the dots: right of a wire going down, on a
 * wire between two columns, and outside one that goes round the side.
 */
export function labelSpot(curve: Curve): Point & { side: 'right' | 'on' | 'left' } {
  const [from, , , to] = curve
  const { x, y } = pointOn(curve, 0.5)
  if (goesDown(from, to)) return { x: x + 14, y, side: 'right' }
  if (Math.abs(to.x - from.x) > GUTTER) return { x, y, side: 'on' }
  return from.x >= to.x ? { x: x + 8, y, side: 'right' } : { x: x - 8, y, side: 'left' }
}

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

/**
 * A "uses" wire joins the facing sides of two boxes, clear of the dots. Boxes
 * one above the other are joined round their right sides.
 */
export function usesCurve(code: Box, data: Box): Curve {
  const middle = (box: Box) => box.y + box.height / 2
  const right = (box: Box) => box.x + box.width
  const side = data.x >= right(code) ? 'right' : code.x >= right(data) ? 'left' : 'under'
  if (side === 'under') {
    const from = { x: right(code), y: middle(code) }
    const to = { x: right(data), y: middle(data) }
    const out = Math.max(from.x, to.x) + 70
    return [from, { x: out, y: from.y }, { x: out, y: to.y }, to]
  }
  const from = { x: side === 'right' ? right(code) : code.x, y: middle(code) }
  const to = { x: side === 'right' ? data.x : right(data), y: middle(data) }
  const half = (to.x - from.x) / 2
  return [from, { x: from.x + half, y: from.y }, { x: to.x - half, y: to.y }, to]
}

export const pathOf = ([a, b, c, d]: Curve) =>
  `M${a.x},${a.y} C${b.x},${b.y} ${c.x},${c.y} ${d.x},${d.y}`

/** The point a share of the way along, from 0 to 1. */
export function pointOn([a, b, c, d]: Curve, u: number): Point {
  const v = 1 - u
  const mix = (p: number, q: number, r: number, s: number) =>
    v * v * v * p + 3 * v * v * u * q + 3 * v * u * u * r + u * u * u * s
  return { x: mix(a.x, b.x, c.x, d.x), y: mix(a.y, b.y, c.y, d.y) }
}
