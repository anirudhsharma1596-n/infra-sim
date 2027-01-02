import { Handle, Position, type Node, type NodeProps } from '@xyflow/react'
import { memo } from 'react'
import { components } from '../../catalog/index.ts'
import type { ComponentType, Provider } from '../../catalog/types.ts'
import { displayName } from '../../engine/design.ts'
import type { NodeTick } from '../../engine/load/types.ts'
import { ComponentIcon } from '../ComponentIcon.tsx'
import { loadLevel } from '../loadLevel.ts'

export type CanvasNode = Node<
  { componentType: ComponentType; provider: Provider; load?: NodeTick; tag?: string },
  'component'
>

export const ComponentNode = memo(function ComponentNode({
  id,
  data,
  selected,
}: NodeProps<CanvasNode>) {
  const { componentType, provider, load, tag } = data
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
      } ${level && selected ? 'ring-1 ring-ink' : ''}`}
    >
      {!setting && <Handle type="target" position={Position.Left} />}
      {tag && (
        <span className="absolute -top-2 left-2 rounded border border-line bg-surface px-1 text-[10px] whitespace-nowrap text-muted">
          {tag}
        </span>
      )}
      {components[componentType].runtime === 'user-code' && (
        <span className="absolute -top-2 right-2 rounded border border-line bg-surface px-1 text-[10px] text-muted">
          your code
        </span>
      )}
      <ComponentIcon type={componentType} size="box" />
      <div className="flex min-w-0 flex-col">
        <span className="truncate text-sm font-semibold">
          {displayName({ id, type: componentType })}
        </span>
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
      {!setting && <Handle type="source" position={Position.Right} />}
    </div>
  )
})
