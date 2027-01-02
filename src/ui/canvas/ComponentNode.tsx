import { Handle, Position, type Node, type NodeProps } from '@xyflow/react'
import { memo } from 'react'
import { components } from '../../catalog/index.ts'
import type { ComponentType, Provider } from '../../catalog/types.ts'
import type { NodeTick } from '../../engine/load/types.ts'
import { ComponentIcon } from '../ComponentIcon.tsx'
import { loadLevel } from '../loadLevel.ts'
import { usePeek, type Peek } from './usePeek.tsx'

export type CanvasNode = Node<
  {
    componentType: ComponentType
    title: string
    provider: Provider
    load?: NodeTick
    tag?: string
    /** A box in an Agent Loop: when it runs there. `open` where a model picks it. */
    badge?: { text: string; open?: boolean }
    /** An Agent Loop: how many boxes it holds, how it runs them, and what stops it. */
    steps?: number
    how?: string
    problem?: string | null
    /** An Agent Loop: as small as its boxes let it be dragged. */
    need?: { width: number; height: number }
    /** What an Agent Loop does about this step failing, or asks first. */
    rules?: string
    /** The move of a followed request happens here, and what to write about it. */
    traced?: { note?: string; peek?: Peek }
  },
  'component' | 'loop'
>

/** What the followed request is doing at this box. */
export function TraceNote({ note, peek }: { note?: string; peek?: Peek }) {
  const { trigger, whole } = usePeek(peek)
  if (!note) return null
  return (
    <>
      <span
        data-testid="trace-note"
        {...trigger}
        className={`absolute right-1 -bottom-3 z-10 max-w-52 truncate rounded border-2 border-flow bg-surface px-1 font-mono text-[10px] font-semibold text-ink ${
          peek ? 'nopan nodrag cursor-zoom-in' : ''
        }`}
      >
        {note}
      </span>
      {whole}
    </>
  )
}

/** A box's place in an Agent Loop, shown to its left. */
export function Badge({ text, open }: { text: string; open?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`absolute top-1/2 -left-8 flex size-6 -translate-y-1/2 items-center justify-center rounded-full border border-ink bg-surface text-xs font-semibold ${
        open ? 'border-dashed' : ''
      }`}
    >
      {text}
    </span>
  )
}

export const ComponentNode = memo(function ComponentNode({
  id,
  data,
  selected,
}: NodeProps<CanvasNode>) {
  const { componentType, title, provider, load, tag, badge, rules, traced } = data
  const level = load && loadLevel(load, componentType)
  // The virtual network handles no requests, so nothing connects to it.
  const setting = components[componentType].runtime === 'setting'
  const border = selected
    ? 'border-ink ring-1 ring-ink'
    : `border-line shadow-sm ${setting ? 'border-dashed border-2' : ''}`

  return (
    <div
      className={`relative flex h-full items-center gap-1.5 rounded-lg border bg-surface px-2 text-ink ${
        level?.border ?? border
      } ${level && selected ? 'ring-1 ring-ink' : ''} ${traced ? 'ring-4 ring-flow' : ''}`}
    >
      {!setting && <Handle type="target" position={Position.Left} />}
      {badge && <Badge {...badge} />}
      {tag && (
        <span className="absolute -top-2 left-2 rounded border border-line bg-surface px-1 text-[10px] whitespace-nowrap text-muted">
          {tag}
        </span>
      )}
      {(components[componentType].runtime === 'user-code' || componentType === 'algorithm') && (
        <span className="absolute -top-2 right-2 rounded border border-line bg-surface px-1 text-[10px] text-muted">
          your code
        </span>
      )}
      <ComponentIcon type={componentType} size="box" />
      <div className="flex min-w-0 flex-col">
        <span className="truncate text-sm font-semibold">{title}</span>
        {componentType !== 'users' && (
          <span className="truncate text-xs text-muted">
            {components[componentType].name[provider]}
          </span>
        )}
        <code className="truncate text-xs text-muted">{id}</code>
      </div>
      {level && (
        <span
          className={`absolute -bottom-2 left-2 rounded border border-line bg-surface px-1 text-[10px] font-semibold whitespace-nowrap ${level.text}`}
        >
          {level.label}
        </span>
      )}
      {!level && rules && (
        <span className="absolute -bottom-2 left-2 rounded border border-line bg-surface px-1 text-[10px] whitespace-nowrap text-muted">
          {rules}
        </span>
      )}
      <TraceNote note={traced?.note} peek={traced?.peek} />
      {!setting && <Handle type="source" position={Position.Right} />}
    </div>
  )
})
