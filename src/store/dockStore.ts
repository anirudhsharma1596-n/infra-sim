// The panel under the canvas: the code editor, the tests, the trace of one
// request, the load test, the coach and, for the chatbot, the chat.
import { create } from 'zustand'
import { useDesignStore } from './designStore.ts'

type Tab = 'chat' | 'code' | 'tests' | 'trace' | 'load' | 'coach'

interface DockState {
  tab: Tab
  open: boolean
  /** A line the editor should go to. */
  jump: { nodeId: string; line: number } | null
  /** Whether the Load tab's settings are open, or null until the learner chooses. */
  settings: boolean | null
  showSettings: (open: boolean) => void
  show: (tab: Tab) => void
  toggle: () => void
  openCode: (nodeId: string, line?: number) => void
  openTests: () => void
}

export const useDockStore = create<DockState>()((set) => ({
  tab: 'tests',
  // Closed until something in it is wanted, so the canvas has the room.
  open: false,
  jump: null,
  settings: null,
  showSettings: (settings) => set({ settings }),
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
  useDockStore.setState({ settings: null })
  if (project.scenarioId === 'chatbot') useDockStore.setState({ tab: 'chat', open: true })
  // The app opened it for the chat, so it closes with the chat.
  else if (useDockStore.getState().tab === 'chat') {
    useDockStore.setState({ tab: 'tests', open: false })
  }
})
