// Runs the canvas's test cases in the sandbox, and keeps what came of them
// until something they depend on changes.
import { create } from 'zustand'
import { runInSandbox } from '../../sandbox/host.ts'
import { testEnds } from '../engine/check.ts'
import { nameOf } from '../engine/design.ts'
import type { TestResult } from '../engine/types.ts'
import { useDsaStore } from './dsaStore.ts'

interface State {
  /** One for each test, or null when they haven't been run as things are. */
  results: TestResult[] | null
  running: boolean
  /** Why they couldn't be run. */
  problem: string | null
  run: () => Promise<void>
}

/** Goes up when the canvas changes, so an answer about the old one is dropped. */
let generation = 0

export const useTestStore = create<State>()((set, get) => ({
  results: null,
  running: false,
  problem: null,

  run: async () => {
    if (get().running) return
    const { design } = useDsaStore.getState()
    const { input, output } = testEnds(design)
    if (!input || !output) {
      set({ problem: 'A test needs an Input and an Output on the canvas.' })
      return
    }
    const mine = generation
    set({ running: true, problem: null })
    const answer = await runInSandbox({ kind: 'dsa', seed: 1, design, test: true })
    if (mine !== generation) return
    set({ running: false })

    if (answer.kind === 'dsa') return set({ results: answer.result.tests ?? [] })
    if (answer.kind === 'timeout') {
      const where = answer.component ? ` in ${nameOf(design, answer.component)}` : ''
      set({ problem: `Timed out${where}. Is there a loop that never ends?` })
    } else {
      const why = answer.kind === 'crashed' ? answer.message : 'the sandbox sent the wrong results.'
      set({ problem: `The tests stopped: ${why}` })
    }
  },
}))

const signature = () => {
  const { blocks, wires, tests } = useDsaStore.getState().design
  return JSON.stringify([
    blocks.map(({ id, code, atEnd, setting }) => [id, code, atEnd, setting]),
    wires,
    tests,
  ])
}

let tested = signature()
useDsaStore.subscribe(() => {
  const now = signature()
  if (now === tested) return
  tested = now
  generation++
  useTestStore.setState({ results: null, running: false, problem: null })
})
