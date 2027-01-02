// An Agent Loop: a box that holds its steps. They are ordinary boxes placed
// inside it, so this only draws the frame and its heading.
import { Handle, Position, type NodeProps } from '@xyflow/react'
import { memo } from 'react'
import { ComponentIcon } from '../ComponentIcon.tsx'
import { loadLevel } from '../loadLevel.ts'
import { Badge, TraceNote, type CanvasNode } from './ComponentNode.tsx'
import { LoopResize } from './LoopResize.tsx'

export const LoopNode = memo(function LoopNode({ id, data, selected }: NodeProps<CanvasNode>) {
  const { title, load, tag, badge, steps, how, problem, need, traced } = data
  const level = load && loadLevel(load, 'agent-loop')
  const border = selected ? 'border-ink' : 'border-muted border-dashed'

  return (
    <div
      className={`relative h-full rounded-xl border-2 bg-surface/50 text-ink ${level?.border ?? border} ${
        level && selected ? 'ring-1 ring-ink' : ''
      } ${traced ? 'ring-4 ring-flow' : ''}`}
    >
      <Handle type="target" position={Position.Left} />
      {/* For the arrows shown inside it. None can be drawn from a loop. */}
      <Handle
        type="source"
        position={Position.Left}
        isConnectable={false}
        className="pointer-events-none! opacity-0!"
      />
      <TraceNote note={traced?.note} peek={traced?.peek} />
      {tag && (
        <span className="absolute -top-2 left-2 rounded border border-line bg-surface px-1 text-[10px] whitespace-nowrap text-muted">
          {tag}
        </span>
      )}
      {/* A loop that is a box in another: its number is beside its heading. */}
      {badge && (
        <div className="pointer-events-none absolute inset-x-0 top-0 h-14">
          <Badge {...badge} />
        </div>
      )}
      <div className="flex items-center gap-1.5 px-2 pt-2.5">
        <ComponentIcon type="agent-loop" size="box" />
        <div className="flex min-w-0 flex-col leading-tight">
          <span className="truncate text-sm font-semibold">{title}</span>
          <span className="truncate text-xs text-muted">
            <code>{id}</code> · {how}
          </span>
        </div>
      </div>
      {problem && (
        <span
          title={`${problem}.`}
          className="absolute -top-2 right-2 rounded border border-warn bg-surface px-1 text-[10px] font-semibold text-warn"
        >
          ▲ can’t run
        </span>
      )}
      {steps === 0 && (
        <p className="absolute inset-x-3 bottom-4 rounded-md border border-dashed border-muted px-2 py-5 text-center text-xs text-muted">
          Drag a Tool, an LLM or an Agent here
        </p>
      )}
      {level && (
        <span
          className={`absolute -bottom-2 left-2 rounded border border-line bg-surface px-1 text-[10px] font-semibold whitespace-nowrap ${level.text}`}
        >
          {level.label}
        </span>
      )}
      {need && <LoopResize id={id} title={title} min={need} />}
    </div>
  )
})
