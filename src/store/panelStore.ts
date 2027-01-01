// Which part of the panel beside the canvas is showing.
import { create } from 'zustand'
import { useDesignStore } from './designStore.ts'

/** The challenge's goals, how to build, or the box that is selected. */
export type Panel = 'goals' | 'help' | 'box'

export const usePanelStore = create<{ panel: Panel; show: (panel: Panel) => void }>()((set) => ({
  panel: 'goals',
  show: (panel) => set({ panel }),
}))

// Selecting a box shows it. Letting go of it, or opening another canvas, goes back.
useDesignStore.subscribe(({ project, selectedNodes }, before) => {
  const { panel, show } = usePanelStore.getState()
  if (project.scenarioId !== before.project.scenarioId) return show('goals')
  const one = selectedNodes.length === 1 ? selectedNodes[0] : undefined
  const was = before.selectedNodes.length === 1 ? before.selectedNodes[0] : undefined
  if (one === was) return
  if (one) show('box')
  else if (panel === 'box') show('goals')
})
