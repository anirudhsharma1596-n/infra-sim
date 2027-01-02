// The canvases saved as components, for use on an infra canvas. Kept in this
// browser. A box that is already on a canvas has a copy of its own.
import { create } from 'zustand'
import { deleteComponent, readComponents, saveComponent } from '../../store/persistence.ts'
import { componentSchema } from '../engine/schema.ts'
import type { DsaComponent, DsaDesign } from '../engine/types.ts'

const NOT_KEPT = 'This browser won’t store data, so this is gone after a reload.'

interface State {
  saved: DsaComponent[]
  /** Why the browser couldn't keep or read them. */
  problem: string | null
  restore: () => Promise<void>
  /** Saves under this name, in place of one that has it already. */
  save: (name: string, design: DsaDesign) => Promise<void>
  remove: (name: string) => Promise<void>
}

const byName = (a: DsaComponent, b: DsaComponent) => a.name.localeCompare(b.name)

export const useComponentStore = create<State>()((set, get) => ({
  saved: [],
  problem: null,

  restore: async () => {
    try {
      const found = await readComponents()
      const saved = found.flatMap((design) => {
        const result = componentSchema.safeParse(design)
        return result.success ? [result.data] : []
      })
      set({ saved: saved.sort(byName) })
    } catch {
      set({ problem: 'The components saved in this browser couldn’t be read.' })
    }
  },

  save: async (name, design) => {
    const component = { ...design, name }
    const others = get().saved.filter((other) => other.name !== name)
    set({ saved: [...others, component].sort(byName), problem: null })
    try {
      await saveComponent(name, component)
    } catch {
      set({ problem: NOT_KEPT })
    }
  },

  remove: async (name) => {
    set({ saved: get().saved.filter((other) => other.name !== name), problem: null })
    try {
      await deleteComponent(name)
    } catch {
      set({ problem: NOT_KEPT })
    }
  },
}))
