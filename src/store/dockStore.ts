// The panel under the canvas: the code editor, the tests and the load test.
import { create } from 'zustand'
import { useDesignStore } from './designStore.ts'

type Tab = 'code' | 'tests' | 'load'

interface DockState {
  tab: Tab
  open: boolean
  /** A line the editor should go to. */
  jump: { nodeId: string; line: number } | null
  show: (tab: Tab) => void
  toggle: () => void
  openCode: (nodeId: string, line?: number) => void
  openTests: () => void
}

export const useDockStore = create<DockState>()((set) => ({
  tab: 'tests',
  open: true,
  jump: null,
  show: (tab) => set({ tab }),
  toggle: () => set((state) => ({ open: !state.open })),
  openCode: (nodeId, line) => {
    useDesignStore.getState().selectOnly(nodeId)
    set({ tab: 'code', open: true, jump: line === undefined ? null : { nodeId, line } })
  },
  openTests: () => set({ tab: 'tests', open: true }),
}))
