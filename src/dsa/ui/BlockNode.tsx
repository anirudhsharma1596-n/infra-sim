// A block on the DSA canvas: its name, what it holds now, and its two dots.
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react'
import { Fragment, memo, useMemo, type ReactNode } from 'react'
import { hasIn, hasOut } from '../engine/blocks.ts'
import type { BlockKind, BlockState } from '../engine/types.ts'
import { startState, usePlayStore } from '../store/playStore.ts'
import { BlockIcon } from './BlockIcon.tsx'
import { CostHint } from './CostHint.tsx'
import { GraphDrawing, TreeDrawing } from './drawings.tsx'
import { graphWidth, treeWidth } from './layout.ts'

export type BlockNodeType = Node<
  { kind: BlockKind; name: string; setting: string; code: string },
  'block'
>

/** The width of a box with nothing wide in it. */
const WIDTH = 192
const NONE: string[] = []

const Empty = ({ text = 'empty' }: { text?: string }) => (
  <em className="text-xs text-muted">{text}</em>
)

/** One value in a box. Faded once sent on, and marked when it has just arrived. */
function Chip({
  children,
  faded,
  fresh,
}: {
  children: ReactNode
  faded?: boolean
  fresh?: boolean
}) {
  return (
    <span
      data-testid="chip"
      data-fresh={fresh || undefined}
      data-sent={faded || undefined}
      className={`max-w-full truncate rounded border px-1.5 font-mono text-xs ${
        fresh ? 'border-flow bg-flow/20 font-semibold' : 'border-primary/50 bg-primary/10'
      } ${faded ? 'opacity-40' : ''}`}
    >
      {children}
    </span>
  )
}

const Row = ({ children }: { children: ReactNode }) => (
  <div className="flex w-full flex-wrap items-center justify-center gap-1">{children}</div>
)

const End = ({ children }: { children: string }) => (
  <span className="text-[10px] text-muted">{children}</span>
)

function Contents({
  kind,
  setting,
  state,
  fresh,
}: {
  kind: BlockKind
  setting: string
  state: BlockState
  fresh: string[]
}) {
  const chips = state.items.map((item, at) => (
    <Chip key={at} faded={at < state.sent} fresh={fresh.includes(String(at))}>
      {item}
    </Chip>
  ))

  if (kind === 'input' || kind === 'array') return <Row>{chips.length ? chips : <Empty />}</Row>
  if (kind === 'output') return <Row>{chips.length ? chips : <Empty text="waiting" />}</Row>
  if (kind === 'queue' || kind === 'stack') {
    return (
      <Row>
        <End>{kind === 'queue' ? 'front' : 'bottom'}</End>
        {chips.length ? chips : <Empty />}
        <End>{kind === 'queue' ? 'back' : 'top'}</End>
      </Row>
    )
  }
  if (kind === 'list') {
    return (
      <Row>
        {chips.length ? (
          chips.map((chip, at) => (
            <Fragment key={at}>
              {at > 0 && <End>→</End>}
              {chip}
            </Fragment>
          ))
        ) : (
          <Empty />
        )}
      </Row>
    )
  }
  if (kind === 'map') {
    return (
      <Row>
        {state.entries.length ? (
          state.entries.map(([key, value]) => (
            <Chip key={key} fresh={fresh.includes(key)}>
              {key} : {value}
            </Chip>
          ))
        ) : (
          <Empty />
        )}
      </Row>
    )
  }
  if (kind === 'bst' || kind === 'tree') {
    return state.tree.length ? <TreeDrawing tree={state.tree} fresh={fresh} /> : <Empty />
  }
  if (kind === 'graph') {
    return <GraphDrawing edges={setting} seen={state.seen} fresh={fresh} />
  }
  return null
}

export const BlockNode = memo(function BlockNode({ id, data, selected }: NodeProps<BlockNodeType>) {
  const { kind, name, setting, code } = data
  const start = useMemo(() => startState({ kind, setting }), [kind, setting])
  const state = usePlayStore((play) => play.view[id]) ?? start
  const active = usePlayStore((play) => play.active === id)
  const failed = usePlayStore((play) => play.failed === id)
  const called = usePlayStore((play) => play.called.includes(id))
  const fresh = usePlayStore((play) => play.fresh[id] ?? NONE)
  const ended = usePlayStore((play) => play.ends[id])

  const drawing =
    kind === 'graph'
      ? graphWidth(setting)
      : kind === 'bst' || kind === 'tree'
        ? treeWidth(state.tree)
        : 0
  const border =
    active || called
      ? 'border-flow ring-2 ring-flow'
      : failed
        ? 'border-fail ring-2 ring-fail'
        : selected
          ? 'border-ink ring-1 ring-ink'
          : 'border-line shadow-sm'

  return (
    <div
      data-testid={`block-${id}`}
      data-active={active || undefined}
      data-called={called || undefined}
      className={`relative flex flex-col items-center gap-1.5 rounded-lg border bg-surface px-2 py-4 text-ink ${border}`}
      style={{ width: Math.max(WIDTH, drawing + 24) }}
    >
      {hasIn(kind) && (
        <Handle type="target" position={Position.Top} className="dsa-port">
          in
        </Handle>
      )}
      <CostHint kind={kind} className="nodrag nopan absolute top-1 right-1">
        {(describedBy) => (
          <button
            type="button"
            aria-label={`Time and space of ${name}`}
            aria-describedby={describedBy}
            className="cursor-help rounded border border-line bg-page px-1 text-[10px] text-muted hover:text-ink"
          >
            Big O
          </button>
        )}
      </CostHint>
      <div className="flex max-w-full items-center gap-1.5">
        <BlockIcon kind={kind} size="box" />
        <span className="truncate text-sm font-semibold">{name}</span>
      </div>
      {kind === 'code' && (
        <pre className="w-full overflow-hidden font-mono text-[11px] leading-snug text-muted">
          {code.split('\n').slice(0, 4).join('\n')}
        </pre>
      )}
      <Contents kind={kind} setting={setting} state={state} fresh={fresh} />
      {state.vars.length > 0 && (
        <Row>
          {state.vars.map(([variable, value]) => (
            <Chip key={variable}>
              {variable} = {value}
            </Chip>
          ))}
        </Row>
      )}
      {ended && (
        <div className="absolute top-1/2 right-full mr-2 w-max max-w-56 -translate-y-1/2 rounded-md border border-flow bg-surface px-1.5 py-0.5 font-mono text-[11px]">
          <span className="block text-muted">at the end</span>
          {ended.map((line, at) => (
            <span key={at} className="block">
              {line}
            </span>
          ))}
        </div>
      )}
      {hasOut(kind) && (
        <Handle id="out" type="source" position={Position.Bottom} className="dsa-port">
          out
        </Handle>
      )}
      {kind === 'code' && (
        <Handle id="uses" type="source" position={Position.Right} className="dsa-port uses">
          uses
        </Handle>
      )}
    </div>
  )
})
