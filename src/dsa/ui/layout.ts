// Where the circles of a tree and a graph go, and how wide that makes a box.
import type { TreeNode } from '../engine/types.ts'
import { parseEdges } from '../engine/values.ts'

export const GAP = 28
export const R = 12

/** Each node's column (left to right, in order) and row (how deep it is). */
export function placeTree(tree: TreeNode[]) {
  const places = new Map<number, { column: number; row: number }>()
  let column = 0
  const seen = new Set<number>()
  function place(at: number | null, row: number) {
    // The nodes come out of the sandbox, so a loop among them is possible.
    if (at === null || !tree[at] || seen.has(at)) return
    seen.add(at)
    place(tree[at].left, row + 1)
    places.set(at, { column: column++, row })
    place(tree[at].right, row + 1)
  }
  if (tree.length) place(0, 0)
  return places
}

export const treeWidth = (tree: TreeNode[]) => tree.length * GAP

export const graphRadius = (count: number) => Math.max(46, count * 10)
export const graphSize = (count: number) => graphRadius(count) * 2 + R * 2 + 4
export const graphWidth = (edges: string) => graphSize(parseEdges(edges).size)
