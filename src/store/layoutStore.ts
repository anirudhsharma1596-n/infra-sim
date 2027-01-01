// How big the learner has made the panels. Kept in this browser.
import { create } from 'zustand'

const KEY = 'system-sim:layout'

interface Sizes {
  /** Width of the right panel in pixels, or null for the usual one. */
  panelWidth: number | null
  /** Height of the bottom panel in pixels, or null for the usual one. */
  dockHeight: number | null
}

function saved(): Sizes {
  const size = (value: unknown) => (typeof value === 'number' && value > 0 ? value : null)
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>
    return { panelWidth: size(kept.panelWidth), dockHeight: size(kept.dockHeight) }
  } catch {
    return { panelWidth: null, dockHeight: null }
  }
}

export const useLayoutStore = create<Sizes & { resize: (sizes: Partial<Sizes>) => void }>()(
  (set, get) => ({
    ...saved(),
    resize: (sizes) => {
      set(sizes)
      const { panelWidth, dockHeight } = get()
      try {
        localStorage.setItem(KEY, JSON.stringify({ panelWidth, dockHeight }))
      } catch {
        // Storage can be blocked; the sizes are then not remembered.
      }
    },
  }),
)
