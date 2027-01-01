// The consistent hashing lab: the code being written and what its last run found.
// It is kept apart from the design on the canvas.
import { create } from 'zustand'
import {
  judge,
  MIN_SERVERS,
  SERVER_NAMES,
  shardRuns,
  START_SERVERS,
  toAnswers,
  type LabTest,
  type ShardAnswers,
} from '../engine/labs/hashing.ts'
import type { CodeError } from '../engine/logic/types.ts'
import { starter } from '../labs/hashing/starter.ts'
import { runInSandbox, type SandboxResult } from '../sandbox/host.ts'
import { readLab, saveLab } from './persistence.ts'

const LAB_ID = 'consistent-hashing'

export type LabRun = { code: string } & (
  | { kind: 'judged'; tests: LabTest[]; answers: ShardAnswers }
  | { kind: 'error'; error: CodeError }
  | { kind: 'stopped'; why: string }
)

interface LabState {
  /** Null until the saved code has been read. */
  code: string | null
  saveState: 'saved' | 'saving' | 'off'
  running: boolean
  last: LabRun | null
  /** Servers on screen, and how many there were before the last change. */
  servers: number
  previous: number | null
  load: () => Promise<void>
  setCode: (code: string) => void
  run: () => Promise<void>
  resize: (by: 1 | -1) => void
}

function reportOf(code: string, result: SandboxResult): LabRun {
  if (result.kind === 'timeout') {
    const why = 'Your code ran too long and was stopped. Look for a loop that never ends.'
    return { code, kind: 'stopped', why }
  }
  if (result.kind === 'crashed') {
    return { code, kind: 'stopped', why: `The run stopped: ${result.message}` }
  }
  if (result.kind === 'sharded') {
    const { owners, error } = result.result
    if (error) return { code, kind: 'error', error }
    // The code shares the worker, so check that every question has its answer.
    const runs = shardRuns()
    if (
      owners.length === runs.length &&
      runs.every((run, i) => owners[i]!.length === run.keys.length)
    ) {
      const answers = toAnswers(owners)
      return { code, kind: 'judged', answers, tests: judge(answers) }
    }
  }
  return { code, kind: 'stopped', why: 'The run stopped: the sandbox sent the wrong results.' }
}

export const useLabStore = create<LabState>()((set, get) => ({
  code: null,
  saveState: 'saved',
  running: false,
  last: null,
  servers: START_SERVERS,
  previous: null,

  load: async () => {
    if (get().code !== null) return
    try {
      const saved = await readLab(LAB_ID)
      if (get().code === null) set({ code: saved ?? starter })
    } catch {
      set({ code: starter, saveState: 'off' })
    }
  },

  setCode: (code) => {
    set({ code })
    if (get().saveState === 'off') return
    set({ saveState: 'saving' })
    saveLab(LAB_ID, code).then(
      () => {
        if (get().code === code) set({ saveState: 'saved' })
      },
      () => set({ saveState: 'off' }),
    )
  },

  run: async () => {
    const { code, running } = get()
    if (code === null || running) return
    set({ running: true })
    const result = await runInSandbox({ kind: 'shards', seed: 1, code, runs: shardRuns() })
    set({ running: false, last: reportOf(code, result) })
  },

  resize: (by) => {
    const { servers } = get()
    const next = Math.min(Math.max(servers + by, MIN_SERVERS), SERVER_NAMES.length)
    if (next !== servers) set({ servers: next, previous: servers })
  },
}))
