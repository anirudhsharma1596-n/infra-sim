// Which request the Trace tab follows, which of its moves is picked, and
// playing them one after another.
import { create } from 'zustand'
import { useDockStore } from './dockStore.ts'
import { useRunStore, type TestResult } from './runStore.ts'

export type Speed = 1 | 2 | 0.5

/** How long each move is shown when playing, and how long its data takes to cross. */
export const MOVE_MS = 1200
export const CROSS_MS = 800

interface TraceState {
  /** The request followed, by its place among the results. */
  request: number
  /** The move picked, counted from 0. */
  at: number
  playing: boolean
  speed: Speed
  /** Goes up to show a move again that is already picked. */
  again: number
  /** The data of the move is open to be read, so playing waits. */
  held: boolean
  hold: (on: boolean) => void
  /** Shows the Trace tab with this request, from its first move. */
  follow: (request: number) => void
  pick: (at: number) => void
  /** Plays on from the picked move, or from the start after the last. */
  play: () => Promise<void>
  pause: () => void
  cycleSpeed: () => void
}

/** The run of the request followed. There may be fewer than were run before. */
export const followed = (results: TestResult[] | null, request: number) =>
  results?.[request < results.length ? request : 0]?.run

const movesNow = () =>
  followed(useRunStore.getState().results, useTraceStore.getState().request)?.moves ?? []

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Goes up whenever playing starts or stops, so that what was playing ends. */
let generation = 0
/** Goes up each time the data is closed again. */
let releases = 0

export const useTraceStore = create<TraceState>()((set, get) => ({
  request: 0,
  at: 0,
  playing: false,
  speed: 1,
  again: 0,
  held: false,
  hold: (held) => {
    if (!held) releases += 1
    set({ held })
  },
  follow: (request) => {
    get().pause()
    set({ request, at: 0 })
    useDockStore.getState().show('trace')
  },
  pick: (at) => {
    get().pause()
    set({ at })
  },
  play: async () => {
    const mine = ++generation
    const restart = get().at >= movesNow().length - 1
    set((state) => ({ playing: true, at: restart ? 0 : state.at, again: state.again + 1 }))
    while (mine === generation) {
      const before = releases
      await wait(MOVE_MS / get().speed)
      if (mine !== generation) return
      // Reading holds the move, and it has a full turn again once closed.
      if (get().held || releases !== before) continue
      if (get().at >= movesNow().length - 1) break
      set({ at: get().at + 1 })
    }
    set({ playing: false })
  },
  pause: () => {
    generation += 1
    set({ playing: false })
  },
  cycleSpeed: () => set(({ speed }) => ({ speed: speed === 1 ? 2 : speed === 2 ? 0.5 : 1 })),
}))

// Another run has its own moves. The same request stays followed.
useRunStore.subscribe(({ results }, before) => {
  if (results === before.results) return
  useTraceStore.getState().pause()
  useTraceStore.setState({ at: 0 })
})

// Nothing plays on once another tab is chosen. Hiding the panel leaves it
// playing, for a bigger view.
useDockStore.subscribe(({ tab }, before) => {
  if (tab !== before.tab && tab !== 'trace') useTraceStore.getState().pause()
})
