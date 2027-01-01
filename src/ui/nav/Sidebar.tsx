import { Fragment } from 'react'
import { components } from '../../catalog/index.ts'
import type { ComponentType } from '../../catalog/types.ts'
import { useDesignStore } from '../../store/designStore.ts'
import { useNavStore } from '../../store/navStore.ts'
import { useProgressStore } from '../../store/progressStore.ts'
import { DRAG_TYPE } from '../canvas/dragType.ts'
import { ComponentIcon } from '../ComponentIcon.tsx'
import { StarRow } from '../StarRow.tsx'
import { hrefOf, useRoute } from './route.ts'
import { sections } from './sections.ts'

const item = 'flex rounded-md border border-line py-1.5 text-left'

export function Sidebar({ onAdd }: { onAdd: (type: ComponentType) => void }) {
  const provider = useDesignStore((state) => state.project.provider)
  const closed = useNavStore((state) => state.closed)
  const route = useRoute()
  const progress = useProgressStore((state) => state.progress)

  return (
    <nav
      aria-label="Menu"
      className="flex w-40 shrink-0 flex-col gap-1 overflow-y-auto border-r border-line bg-surface p-2 lg:w-48"
    >
      {sections.map(({ title, components: parts, problems, screens, screensTitle }) => (
        <details
          key={title}
          open={!closed[title]}
          onToggle={(event) => useNavStore.getState().setClosed(title, !event.currentTarget.open)}
        >
          <summary className="cursor-pointer rounded-md px-1 py-1 text-xs font-semibold text-muted hover:bg-page">
            {title}
          </summary>
          <div className="mt-1 mb-2 flex flex-col gap-1.5">
            {parts?.map((type) => (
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
                className={`${item} cursor-grab items-center gap-2 px-2 hover:bg-page`}
              >
                <ComponentIcon type={type} size="menu" />
                <span className="flex min-w-0 flex-col">
                  <span className="text-sm font-medium">{components[type].label}</span>
                  <span className="text-xs text-muted">{components[type].name[provider]}</span>
                </span>
              </button>
            ))}
            {[
              { heading: problems && 'Problems', links: problems },
              { heading: screensTitle, links: screens },
            ].map(({ heading, links }, i) => (
              <Fragment key={i}>
                {heading && <p className="px-1 pt-1 text-xs text-muted">{heading}</p>}
                {links?.map((screen) => {
                  // The first canvas is the streaming service.
                  const kept = progress[screen.route === 'canvas' ? 'streaming' : screen.route]
                  return (
                    <a
                      key={screen.route}
                      href={hrefOf(screen.route)}
                      aria-current={route === screen.route ? 'page' : undefined}
                      className={`${item} flex-col px-3 text-sm hover:bg-page aria-[current=page]:border-ink aria-[current=page]:font-semibold`}
                    >
                      {screen.label}
                      {kept?.tried && <StarRow progress={kept} />}
                    </a>
                  )
                })}
              </Fragment>
            ))}
          </div>
        </details>
      ))}
    </nav>
  )
}
