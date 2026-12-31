import { ReactFlowProvider } from '@xyflow/react'
import { useEffect, useState } from 'react'
import { autosave, restoreDesign } from './store/persistence.ts'
import { ThemeToggle } from './ui/theme/ThemeToggle.tsx'
import { Toolbar } from './ui/Toolbar.tsx'
import { Workspace } from './ui/Workspace.tsx'

/** Editing waits for this, so an empty design can never overwrite a saved one. */
function useSavedDesign() {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let cancelled = false
    let stop: (() => void) | undefined
    void restoreDesign().then(() => {
      if (cancelled) return
      stop = autosave()
      setReady(true)
    })
    return () => {
      cancelled = true
      stop?.()
    }
  }, [])
  return ready
}

export function App() {
  const ready = useSavedDesign()

  return (
    <ReactFlowProvider>
      <div className="flex h-dvh flex-col bg-page text-ink">
        <header className="flex items-center justify-between gap-3 border-b border-line bg-surface px-4 py-2">
          <h1 className="text-lg font-semibold">System Sim</h1>
          <div className="flex items-center gap-2">
            {ready && <Toolbar />}
            <ThemeToggle />
          </div>
        </header>
        {ready ? (
          <Workspace />
        ) : (
          <main className="flex flex-1 items-center justify-center text-muted">
            Loading your design…
          </main>
        )}
      </div>
    </ReactFlowProvider>
  )
}
