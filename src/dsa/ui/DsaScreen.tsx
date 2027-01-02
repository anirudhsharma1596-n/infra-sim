// The DSA canvas: blocks on the left, the canvas, and the selected block on the
// right.
import { ReactFlowProvider, useReactFlow } from '@xyflow/react'
import { useEffect, useRef } from 'react'
import type { BlockKind } from '../engine/types.ts'
import { useDsaStore } from '../store/dsaStore.ts'
import { usePlayStore } from '../store/playStore.ts'
import { BlockMenu } from './BlockMenu.tsx'
import { DsaCanvas } from './DsaCanvas.tsx'
import { RunBar } from './RunBar.tsx'
import { SidePanel } from './SidePanel.tsx'

/** Ctrl or Cmd with Z undoes; add Shift, or use Y, to redo. */
function useUndoKeys() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return
      // Text fields and code editors keep their own undo.
      const target = event.target as Element
      if (target.closest('input, textarea, select, [contenteditable="true"]')) return

      const key = event.key.toLowerCase()
      if (key !== 'z' && key !== 'y') return
      event.preventDefault()
      const { undo, redo } = useDsaStore.getState()
      if (key === 'y' || event.shiftKey) redo()
      else undo()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}

function Board() {
  const canvas = useRef<HTMLDivElement>(null)
  const { screenToFlowPosition } = useReactFlow()

  /** For clicks and the keyboard: place it in view, without covering anything. */
  function addAtCentre(kind: BlockKind) {
    const box = canvas.current?.getBoundingClientRect()
    if (!box) return
    const centre = screenToFlowPosition({ x: box.x + box.width / 2, y: box.y + box.height / 2 })
    useDsaStore.getState().add(kind, { x: centre.x, y: centre.y - 60 })
  }

  return (
    <main className="flex min-h-0 flex-1">
      <BlockMenu onAdd={addAtCentre} />
      <div className="flex min-w-0 flex-1 flex-col">
        <RunBar />
        <div ref={canvas} className="relative min-h-0 flex-1">
          <DsaCanvas />
        </div>
      </div>
      <SidePanel />
    </main>
  )
}

export function DsaScreen() {
  const ready = useDsaStore((state) => state.ready)
  useUndoKeys()

  useEffect(() => {
    void useDsaStore.getState().restore()
    // Leaving the screen stops what is playing.
    return () => usePlayStore.getState().reset()
  }, [])

  if (!ready) {
    return (
      <main className="flex flex-1 items-center justify-center text-muted">
        Loading your canvas…
      </main>
    )
  }
  // Its own, apart from the one the design canvases share.
  return (
    <ReactFlowProvider>
      <Board />
    </ReactFlowProvider>
  )
}
