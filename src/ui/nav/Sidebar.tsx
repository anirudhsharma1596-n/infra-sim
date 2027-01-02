// The boxes that can be put on the canvas, one line each, by menu. A box with
// several types opens into them, and DSA components are those saved so far.
import { components } from '../../catalog/index.ts'
import type { ComponentType } from '../../catalog/types.ts'
import { useComponentStore } from '../../dsa/store/componentStore.ts'
import type { DsaComponent } from '../../dsa/engine/types.ts'
import { useDesignStore } from '../../store/designStore.ts'
import { useNavStore } from '../../store/navStore.ts'
import { DRAG_TYPE, dragData } from '../canvas/dragType.ts'
import { ComponentIcon } from '../ComponentIcon.tsx'
import { sections, typesOf } from './sections.ts'

type Add = (type: ComponentType, params?: Record<string, unknown>, algorithm?: DsaComponent) => void

const line = 'flex items-center gap-2 rounded-md px-1 py-1 text-left text-sm hover:bg-page'

export function Sidebar({ onAdd }: { onAdd: Add }) {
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
            {parts.map((type) =>
              type === 'algorithm' ? (
                <Algorithms key={type} onAdd={onAdd} />
              ) : typesOf[type] ? (
                <Kinds key={type} type={type} onAdd={onAdd} />
              ) : (
                <Box key={type} type={type} onAdd={onAdd} />
              ),
            )}
          </div>
        </details>
      ))}
    </nav>
  )
}

/** One line for each canvas saved as a component. */
function Algorithms({ onAdd }: { onAdd: Add }) {
  const saved = useComponentStore((state) => state.saved)

  if (!saved.length) {
    return <p className="px-1 py-1 text-xs text-muted">None yet. Save one on the DSA canvas.</p>
  }

  return saved.map((component) => (
    <button
      key={component.name}
      type="button"
      draggable
      aria-label={`Add DSA component: ${component.name}`}
      title={components.algorithm.help}
      onClick={() => onAdd('algorithm', undefined, component)}
      onDragStart={(event) => {
        event.dataTransfer.setData(DRAG_TYPE, dragData('algorithm', component.name))
        event.dataTransfer.effectAllowed = 'copy'
      }}
      className={`${line} cursor-grab`}
    >
      <ComponentIcon type="algorithm" size="menu" />
      <span className="min-w-0 break-words">{component.name}</span>
    </button>
  ))
}

/** A box with several types: it opens into one line for each. */
function Kinds({ type, onAdd }: { type: ComponentType; onAdd: Add }) {
  // Unlike the menus, these start folded away.
  const open = useNavStore((state) => state.closed[type] === false)
  const { setting, types } = typesOf[type]!

  return (
    <details
      open={open}
      onToggle={(event) => useNavStore.getState().setClosed(type, !event.currentTarget.open)}
    >
      <summary className={`${line} cursor-pointer`}>
        <ComponentIcon type={type} size="menu" />
        <span className="min-w-0 flex-1">{components[type].label}</span>
        <span aria-hidden="true" className="text-xs text-muted">
          {open ? '▾' : '▸'}
        </span>
      </summary>
      <div className="ml-4 flex flex-col border-l border-line pl-2">
        {types.map(({ value, label, help }) => (
          <Box
            key={value}
            type={type}
            kind={{ value, label, help, params: { [setting]: value } }}
            onAdd={onAdd}
          />
        ))}
      </div>
    </details>
  )
}

function Box({
  type,
  kind,
  onAdd,
}: {
  type: ComponentType
  /** One of a box's types, where it has several. */
  kind?: { value: string; label: string; help: string; params: Record<string, unknown> }
  onAdd: Add
}) {
  const provider = useDesignStore((state) => state.project.provider)
  const { label, name } = components[type]

  return (
    <button
      type="button"
      draggable
      aria-label={kind ? `Add ${label}: ${kind.label}` : `Add ${label}`}
      // The cloud's own name for it, which the box on the canvas shows too.
      title={kind ? kind.help : name[provider]}
      onClick={() => onAdd(type, kind?.params)}
      onDragStart={(event) => {
        event.dataTransfer.setData(DRAG_TYPE, dragData(type, kind?.value))
        event.dataTransfer.effectAllowed = 'copy'
      }}
      className={`${line} cursor-grab`}
    >
      {!kind && <ComponentIcon type={type} size="menu" />}
      <span className="min-w-0">{kind ? kind.label : label}</span>
    </button>
  )
}
