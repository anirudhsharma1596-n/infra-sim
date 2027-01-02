// The tree and the graph, drawn inside their boxes. Both grow with what they
// hold, so circles never run into each other or off the edge.
import type { TreeNode } from '../engine/types.ts'
import { parseEdges, show } from '../engine/values.ts'
import { GAP, graphRadius, graphSize, placeTree, R, treeWidth } from './layout.ts'

const ROW = 38

const short = (text: string) => (text.length > 4 ? `${text.slice(0, 3)}…` : text)

function Circle({ x, y, text, tone }: { x: number; y: number; text: string; tone: string }) {
  return (
    <>
      <circle cx={x} cy={y} r={R} className="fill-surface" />
      <circle cx={x} cy={y} r={R} className={tone} />
      <text
        x={x}
        y={y + 3.5}
        textAnchor="middle"
        className="fill-ink font-mono text-[10px] font-semibold"
      >
        {short(text)}
      </text>
    </>
  )
}

const plain = 'fill-surface stroke-primary'
const filled = 'fill-primary/20 stroke-primary'
const added = 'fill-flow/30 stroke-flow stroke-2'

export function TreeDrawing({ tree, fresh }: { tree: TreeNode[]; fresh: string[] }) {
  const places = placeTree(tree)
  const x = (at: number) => places.get(at)!.column * GAP + GAP / 2
  const y = (at: number) => places.get(at)!.row * ROW + R + 2
  const rows = Math.max(0, ...[...places.values()].map((place) => place.row)) + 1

  return (
    <svg width={treeWidth(tree)} height={(rows - 1) * ROW + R * 2 + 4} className="block">
      {[...places.keys()].flatMap((at) =>
        [tree[at]!.left, tree[at]!.right]
          .filter((child): child is number => child !== null && places.has(child))
          .map((child) => (
            <path
              key={`${at}-${child}`}
              d={`M${x(at)} ${y(at)}L${x(child)} ${y(child)}`}
              className="stroke-muted"
              strokeWidth={1.5}
            />
          )),
      )}
      {[...places.keys()].map((at) => (
        <g key={at} data-testid="tree-node" data-fresh={fresh.includes(String(at)) || undefined}>
          <Circle
            x={x(at)}
            y={y(at)}
            text={tree[at]!.value}
            tone={fresh.includes(String(at)) ? added : filled}
          />
        </g>
      ))}
    </svg>
  )
}

export function GraphDrawing({
  edges,
  seen,
  fresh,
}: {
  edges: string
  seen: string[]
  fresh: string[]
}) {
  const next = parseEdges(edges)
  const names = [...next.keys()].map(show).sort()
  const radius = graphRadius(names.length)
  const size = graphSize(names.length)
  const at = new Map(
    names.map((name, index) => {
      const angle = -Math.PI / 2 + (index * 2 * Math.PI) / names.length
      return [
        name,
        { x: size / 2 + radius * Math.cos(angle), y: size / 2 + radius * Math.sin(angle) },
      ]
    }),
  )
  if (!names.length) return <em className="text-xs text-muted">no edges</em>

  return (
    <svg width={size} height={size} className="block">
      {[...next].flatMap(([from, others]) =>
        others
          .filter((to) => show(from) < show(to))
          .map((to) => (
            <path
              key={`${show(from)}-${show(to)}`}
              d={`M${at.get(show(from))!.x} ${at.get(show(from))!.y}L${at.get(show(to))!.x} ${at.get(show(to))!.y}`}
              className="stroke-muted"
              strokeWidth={1.5}
            />
          )),
      )}
      {names.map((name) => (
        <Circle
          key={name}
          x={at.get(name)!.x}
          y={at.get(name)!.y}
          text={name}
          tone={fresh.includes(name) ? added : seen.includes(name) ? filled : plain}
        />
      ))}
    </svg>
  )
}
