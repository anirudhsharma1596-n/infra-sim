import type { ComponentType } from '../../catalog/types.ts'
import { freePosition } from '../../engine/design.ts'
import { useDesignStore } from '../../store/designStore.ts'
import { canvasRoute, goTo } from '../nav/route.ts'
import { Sidebar } from '../nav/Sidebar.tsx'
import { HashingLab } from './HashingLab.tsx'

export function LabScreen() {
  /** The canvas isn't on screen, so put the component there and go and look. */
  function addThenShow(type: ComponentType) {
    const { project, add } = useDesignStore.getState()
    add(type, freePosition(project, { x: 200, y: 0 }))
    // The canvas used last, which is the one the component went onto.
    goTo(canvasRoute(project.scenarioId))
  }

  return (
    <main className="flex min-h-0 flex-1">
      <Sidebar onAdd={addThenShow} />
      <HashingLab />
    </main>
  )
}
