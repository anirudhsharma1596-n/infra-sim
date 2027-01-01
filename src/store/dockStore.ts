// The panel under the canvas: the code editor, the tests, the load test, the
// coach and, for the chatbot, the chat.
import { create } from 'zustand'
import { useDesignStore } from './designStore.ts'

type Tab = 'chat' | 'code' | 'tests' | 'load' | 'coach'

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

// The chatbot opens on its chat, and no other canvas has one.
useDesignStore.subscribe(({ project }, before) => {
  if (project.scenarioId === before.project.scenarioId) return
  if (project.scenarioId === 'chatbot') useDockStore.setState({ tab: 'chat', open: true })
  else if (useDockStore.getState().tab === 'chat') useDockStore.setState({ tab: 'tests' })
})
