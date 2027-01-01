// Code that came from a file runs only after the learner says so.
import { create } from 'zustand'
import { useDesignStore } from './designStore.ts'
import { designSignature } from './signature.ts'

/** Where a run was asked for, which is where the question is shown. */
export type Asker = 'dock' | 'details'

interface ReviewState {
  /** Imported code waiting for the learner's yes, and what to do once given. */
  pending: { ids: string[]; signature: string; action: () => Promise<void>; at: Asker } | null
  /** Runs the action now, or first asks about code from a file. */
  guard: (action: () => Promise<void>, at?: Asker) => Promise<void>
  approve: () => Promise<void>
  dismiss: () => void
}

export const unreviewedIds = () =>
  useDesignStore
    .getState()
    .project.nodes.filter((node) => node.unreviewed)
    .map((node) => node.id)

export const useReviewStore = create<ReviewState>()((set, get) => ({
  pending: null,

  guard: async (action, at = 'dock') => {
    const ids = unreviewedIds()
    if (ids.length === 0) {
      set({ pending: null })
      return action()
    }
    const signature = designSignature(useDesignStore.getState().project)
    set({ pending: { ids, signature, action, at } })
  },

  approve: async () => {
    const { pending } = get()
    if (!pending) return
    const design = useDesignStore.getState()
    // Approve only what was listed. If the design changed meanwhile, ask again.
    if (pending.signature === designSignature(design.project)) design.markReviewed()
    set({ pending: null })
    await get().guard(pending.action, pending.at)
  },

  dismiss: () => set({ pending: null }),
}))
