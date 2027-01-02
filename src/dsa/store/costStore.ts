// Counts the steps the canvas takes at several sizes, in the sandbox, and keeps
// what came of it until something it depends on changes.
import { create } from 'zustand'
import { runInSandbox } from '../../sandbox/host.ts'
import type { Costs } from '../engine/cost.ts'
import { nameOf, runsAs } from '../engine/design.ts'
import { useDsaStore } from './dsaStore.ts'

interface State {
  /** Null when not measured as things are. */
  result: Costs | null
  running: boolean
  measure: () => Promise<void>
}

/** Goes up when the canvas changes, so an answer about the old one is dropped. */
let generation = 0

const failed = (problem: string): Costs => ({ points: [], problem })

export const useCostStore = create<State>()((set, get) => ({
  result: null,
  running: false,

  measure: async () => {
    if (get().running) return
    const { design } = useDsaStore.getState()
    if (!design.blocks.length) {
      set({ result: failed('It needs an Input and an Output to be measured.') })
      return
    }
    const mine = generation
    set({ running: true, result: null })
    const answer = await runInSandbox({ kind: 'dsa', seed: 1, design, measure: true })
    if (mine !== generation) return
    set({ running: false })

    if (answer.kind === 'dsa' && answer.result.cost) return set({ result: answer.result.cost })
    if (answer.kind === 'timeout') {
      const where = answer.component ? ` in ${nameOf(design, answer.component)}` : ''
      set({ result: failed(`Timed out${where}. Is there a loop that never ends?`) })
    } else {
      const why = answer.kind === 'crashed' ? answer.message : 'the sandbox sent the wrong results.'
      set({ result: failed(`It couldn't be measured: ${why}`) })
    }
  },
}))

let measured = runsAs(useDsaStore.getState().design)
useDsaStore.subscribe(() => {
  const now = runsAs(useDsaStore.getState().design)
  if (now === measured) return
  measured = now
  generation++
  useCostStore.setState({ result: null, running: false })
})
