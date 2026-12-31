import { components } from '../../catalog/index.ts'
import { componentTypes, type ComponentType } from '../../catalog/types.ts'
import { useDesignStore } from '../../store/designStore.ts'

export const DRAG_TYPE = 'application/x-system-sim-component'

export function Palette({ onAdd }: { onAdd: (type: ComponentType) => void }) {
  const provider = useDesignStore((state) => state.project.provider)

  return (
    <nav
      aria-label="Add components"
      className="flex w-40 shrink-0 flex-col gap-1.5 overflow-y-auto border-r border-line bg-surface p-2 lg:w-48"
    >
      <h2 className="px-1 text-xs font-semibold tracking-wide text-muted uppercase">Add</h2>
      {componentTypes
        // There is always exactly one Users, already on the canvas.
        .filter((type) => type !== 'users')
        .map((type) => (
          <button
            key={type}
            type="button"
            draggable
            aria-label={`Add ${components[type].label}`}
            onClick={() => onAdd(type)}
            onDragStart={(event) => {
              event.dataTransfer.setData(DRAG_TYPE, type)
              event.dataTransfer.effectAllowed = 'copy'
            }}
            className="flex cursor-grab flex-col items-start rounded-md border border-line px-3 py-1.5 text-left hover:bg-page"
          >
            <span className="text-sm font-medium">{components[type].label}</span>
            <span className="text-xs text-muted">{components[type].name[provider]}</span>
          </button>
        ))}
    </nav>
  )
}
