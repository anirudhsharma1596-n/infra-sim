// The boxes that can be put on the canvas, one line each, by menu.
import { components } from '../../catalog/index.ts'
import type { ComponentType } from '../../catalog/types.ts'
import { useDesignStore } from '../../store/designStore.ts'
import { useNavStore } from '../../store/navStore.ts'
import { DRAG_TYPE } from '../canvas/dragType.ts'
import { ComponentIcon } from '../ComponentIcon.tsx'
import { sections } from './sections.ts'

export function Sidebar({ onAdd }: { onAdd: (type: ComponentType) => void }) {
  const provider = useDesignStore((state) => state.project.provider)
  const closed = useNavStore((state) => state.closed)

  return (
    <nav
      aria-label="Components"
      className="flex w-40 shrink-0 flex-col gap-2 overflow-y-auto border-r border-line bg-surface p-2 lg:w-48"
    >
      {sections.map(({ title, components: parts }) => (
        <details
          key={title}
          open={!closed[title]}
          onToggle={(event) => useNavStore.getState().setClosed(title, !event.currentTarget.open)}
        >
          <summary className="cursor-pointer rounded-md px-1 py-1 text-xs font-semibold text-muted hover:bg-page">
            {title}
          </summary>
          <div className="mt-0.5 flex flex-col">
            {parts.map((type) => (
              <button
                key={type}
                type="button"
                draggable
                aria-label={`Add ${components[type].label}`}
                // The cloud's own name for it, which the box on the canvas shows too.
                title={components[type].name[provider]}
                onClick={() => onAdd(type)}
                onDragStart={(event) => {
                  event.dataTransfer.setData(DRAG_TYPE, type)
                  event.dataTransfer.effectAllowed = 'copy'
                }}
                className="flex cursor-grab items-center gap-2 rounded-md px-1 py-1 text-left text-sm hover:bg-page"
              >
                <ComponentIcon type={type} size="menu" />
                <span className="min-w-0">{components[type].label}</span>
              </button>
            ))}
          </div>
        </details>
      ))}
    </nav>
  )
}
