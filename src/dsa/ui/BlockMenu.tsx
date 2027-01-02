// The blocks that can be put on the DSA canvas, one line each. Pointing at one
// shows what it does, and its time and space.
import { blockTypes } from '../engine/blocks.ts'
import type { BlockKind } from '../engine/types.ts'
import { BlockIcon } from './BlockIcon.tsx'
import { BLOCK_DRAG, blockMenu } from './blockLooks.ts'
import { CostHint } from './CostHint.tsx'

export function BlockMenu({ onAdd }: { onAdd: (kind: BlockKind) => void }) {
  return (
    <nav
      aria-label="Blocks"
      className="flex w-40 shrink-0 flex-col gap-2 overflow-y-auto border-r border-line bg-surface p-2 lg:w-48"
    >
      {blockMenu.map(({ title, kinds }) => (
        <details key={title} open>
          <summary className="cursor-pointer rounded-md px-1 py-1 text-xs font-semibold text-muted hover:bg-page">
            {title}
          </summary>
          <div className="mt-0.5 flex flex-col">
            {kinds.map((kind) => (
              <CostHint key={kind} kind={kind} className="flex flex-col">
                {(describedBy) => (
                  <button
                    type="button"
                    draggable
                    aria-label={`Add ${blockTypes[kind].label}`}
                    aria-describedby={describedBy}
                    onClick={() => onAdd(kind)}
                    onDragStart={(event) => {
                      event.dataTransfer.setData(BLOCK_DRAG, kind)
                      event.dataTransfer.effectAllowed = 'copy'
                    }}
                    className="flex cursor-grab items-center gap-2 rounded-md px-1 py-1 text-left text-sm hover:bg-page"
                  >
                    <BlockIcon kind={kind} size="menu" />
                    <span className="min-w-0">{blockTypes[kind].label}</span>
                  </button>
                )}
              </CostHint>
            ))}
          </div>
        </details>
      ))}
    </nav>
  )
}
