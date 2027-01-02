import { ReactFlowProvider } from '@xyflow/react'
import { useEffect, useLayoutEffect, useState } from 'react'
import { useComponentStore } from './dsa/store/componentStore.ts'
import { DsaScreen } from './dsa/ui/DsaScreen.tsx'
import { isScenarioId, type ScenarioId } from './scenarios/index.ts'
import { useDesignStore } from './store/designStore.ts'
import { autosave, restoreDesign } from './store/persistence.ts'
import { useProgressStore } from './store/progressStore.ts'
import { LabScreen } from './ui/lab/LabScreen.tsx'
import { isLabId } from './engine/labs/index.ts'
import { CheckStars } from './ui/CheckStars.tsx'
import { Breadcrumb } from './ui/nav/Breadcrumb.tsx'
import { hrefOf, parseRoute, useRoute, type Route } from './ui/nav/route.ts'
import { ProblemsScreen } from './ui/problems/ProblemsScreen.tsx'
import { ThemeToggle } from './ui/theme/ThemeToggle.tsx'
import { Toolbar } from './ui/Toolbar.tsx'
import { Workspace } from './ui/Workspace.tsx'

/** The canvas a screen shows. The Problems page and the labs have none. */
const canvasOf = (route: Route): ScenarioId | null => (isScenarioId(route) ? route : null)

/** Editing waits for this, so an empty design can never overwrite a saved one. */
function useSavedDesign() {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let cancelled = false
    let stop: (() => void) | undefined
    const shown = canvasOf(parseRoute(window.location.hash)) ?? 'streaming'
    void Promise.all([
      restoreDesign(shown),
      useProgressStore.getState().restore(),
      useComponentStore.getState().restore(),
    ]).then(() => {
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
  const route = useRoute()
  const canvas = canvasOf(route)
  const shown = useDesignStore((state) => state.project.scenarioId)

  // Before the screen is painted, so one canvas never shows as the other.
  useLayoutEffect(() => {
    if (ready && canvas) useDesignStore.getState().open(canvas)
  }, [ready, canvas])

  return (
    // A canvas of its own for each design, so each starts fitted to the screen.
    <ReactFlowProvider key={shown}>
      <div className="flex h-dvh flex-col bg-page text-ink">
        <header className="flex items-center justify-between gap-3 border-b border-line bg-surface px-4 py-2">
          <div className="flex min-w-0 items-center gap-3">
            <h1 className="text-lg font-semibold whitespace-nowrap">
              <a href={hrefOf('problems')}>System Sim</a>
            </h1>
            {route !== 'problems' && <Breadcrumb route={route} />}
          </div>
          <div className="flex items-center gap-2">
            {/* Undo, Import and Export belong to the design on the canvas. */}
            {ready && canvas && <Toolbar />}
            <ThemeToggle />
            {ready && canvas && <CheckStars />}
          </div>
        </header>
        {!ready ? (
          <main className="flex flex-1 items-center justify-center text-muted">
            Loading your design…
          </main>
        ) : route === 'problems' ? (
          <ProblemsScreen />
        ) : route === 'dsa' ? (
          <DsaScreen />
        ) : isLabId(route) ? (
          <LabScreen lab={route} />
        ) : (
          <Workspace />
        )}
      </div>
    </ReactFlowProvider>
  )
}
