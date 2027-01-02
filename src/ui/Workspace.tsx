import { useReactFlow } from '@xyflow/react'
import { useRef } from 'react'
import type { ComponentType } from '../catalog/types.ts'
import type { DsaComponent } from '../dsa/engine/types.ts'
import { freePosition, NODE_HEIGHT, NODE_WIDTH } from '../engine/design.ts'
import { useDesignStore } from '../store/designStore.ts'
import { Canvas } from './canvas/Canvas.tsx'
import { Dock } from './dock/Dock.tsx'
import { Inspector } from './inspector/Inspector.tsx'
import { Sidebar } from './nav/Sidebar.tsx'

export function Workspace() {
  const canvas = useRef<HTMLDivElement>(null)
  const { screenToFlowPosition } = useReactFlow()

  /** For clicks and the keyboard: place it in view, without covering anything. */
  function addAtCentre(
    type: ComponentType,
    params?: Record<string, unknown>,
    algorithm?: DsaComponent,
  ) {
    const box = canvas.current?.getBoundingClientRect()
    if (!box) return
    const centre = screenToFlowPosition({ x: box.x + box.width / 2, y: box.y + box.height / 2 })
    const { project, add } = useDesignStore.getState()
    const preferred = { x: centre.x - NODE_WIDTH / 2, y: centre.y - NODE_HEIGHT / 2 }
    add(type, freePosition(project, preferred, type), params, algorithm)
  }

  return (
    <main className="flex min-h-0 flex-1">
      <Sidebar onAdd={addAtCentre} />
      <div className="flex min-w-0 flex-1 flex-col">
        <div ref={canvas} className="relative min-h-0 flex-1">
          <Canvas />
        </div>
        <Dock />
      </div>
      <Inspector />
    </main>
  )
}
