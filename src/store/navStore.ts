// Which menus in the sidebar are folded away. Kept while moving between screens.
import { create } from 'zustand'

interface NavState {
  closed: Record<string, boolean>
  setClosed: (title: string, closed: boolean) => void
}

export const useNavStore = create<NavState>()((set) => ({
  closed: {},
  setClosed: (title, closed) => set((state) => ({ closed: { ...state.closed, [title]: closed } })),
}))
