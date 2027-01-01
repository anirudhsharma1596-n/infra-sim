import { IconArrowBackUp, IconArrowForwardUp } from '@tabler/icons-react'
import { useReactFlow } from '@xyflow/react'
import { useEffect, useRef } from 'react'
import { isScenarioId } from '../scenarios/index.ts'
import { useDesignStore } from '../store/designStore.ts'
import { exportProject, readProjectFile } from '../store/files.ts'
import { iconButton } from './buttons.ts'
import { FIT } from './canvas/fit.ts'
import { MoreMenu } from './MoreMenu.tsx'
import { canvasRoute, goTo } from './nav/route.ts'

const saveLabels = { saved: 'Saved', saving: 'Saving…', off: 'Not saved' }

/** Ctrl or Cmd with Z undoes; add Shift, or use Y, to redo. */
function useUndoKeys() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return
      // Text fields and code editors keep their own undo.
      const target = event.target as Element
      if (target.closest('input, textarea, select, [contenteditable="true"]')) return

      const key = event.key.toLowerCase()
      const { undo, redo } = useDesignStore.getState()
      if (key !== 'z' && key !== 'y') return
      event.preventDefault()
      if (key === 'y' || event.shiftKey) redo()
      else undo()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}

export function Toolbar() {
  const canUndo = useDesignStore((state) => state.past.length > 0)
  const canRedo = useDesignStore((state) => state.future.length > 0)
  const saveState = useDesignStore((state) => state.saveState)
  const fileInput = useRef<HTMLInputElement>(null)
  const { fitView } = useReactFlow()
  useUndoKeys()

  async function importFile(file: File) {
    const result = await readProjectFile(file)
    const { open, replace, notify } = useDesignStore.getState()
    if (!result.ok) return notify(result.reason)
    const id = result.project.scenarioId
    // A file for the other canvas goes there.
    if (isScenarioId(id)) {
      open(id)
      goTo(canvasRoute(id))
    }
    replace(result.project)
    if (result.project.nodes.some((node) => node.unreviewed)) {
      notify("This file includes code. You'll be asked before it runs.")
    }
    requestAnimationFrame(() => void fitView(FIT))
  }

  return (
    <div className="flex items-center gap-1">
      <span role="status" className="mr-1 text-xs text-muted">
        {saveLabels[saveState]}
      </span>
      <button
        type="button"
        className={iconButton}
        aria-label="Undo"
        title="Undo (Ctrl or ⌘ Z)"
        disabled={!canUndo}
        onClick={() => useDesignStore.getState().undo()}
      >
        <IconArrowBackUp size={19} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={iconButton}
        aria-label="Redo"
        title="Redo (Ctrl or ⌘ Shift Z)"
        disabled={!canRedo}
        onClick={() => useDesignStore.getState().redo()}
      >
        <IconArrowForwardUp size={19} aria-hidden="true" />
      </button>
      <MoreMenu
        onImport={() => fileInput.current?.click()}
        onExport={() => exportProject(useDesignStore.getState().project)}
      />
      <input
        ref={fileInput}
        type="file"
        accept=".json,application/json"
        aria-label="Project file to import"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0]
          // Cleared so that choosing the same file again still counts.
          event.target.value = ''
          if (file) void importFile(file)
        }}
      />
    </div>
  )
}
