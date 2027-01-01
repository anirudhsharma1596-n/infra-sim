// The stars earned so far, by challenge. Kept in the browser, apart from designs.
import { create } from 'zustand'
import { afterCheck, afterSolutionShown, noProgress, type Progress } from '../engine/stars.ts'
import { readProgress, saveProgress } from './persistence.ts'

interface ProgressState {
  progress: Record<string, Progress>
  restore: () => Promise<void>
  checked: (id: string, stars: Progress['best']) => void
  sawSolution: (id: string) => void
}

export const useProgressStore = create<ProgressState>()((set, get) => {
  function update(id: string, change: (progress: Progress) => Progress) {
    const next = change(get().progress[id] ?? noProgress)
    set({ progress: { ...get().progress, [id]: next } })
    // If the browser won't store data, the toolbar already says so.
    saveProgress(id, next).catch(() => {})
  }

  return {
    progress: {},
    restore: async () => {
      try {
        set({ progress: await readProgress() })
      } catch {
        // No storage: stars last as long as the page.
      }
    },
    checked: (id, stars) => update(id, (progress) => afterCheck(progress, stars)),
    sawSolution: (id) => update(id, afterSolutionShown),
  }
})
