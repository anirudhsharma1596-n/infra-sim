// The labs: the code being written in each and what its last run found. They are
// kept apart from the design on the canvas.
import { create } from 'zustand'
import { MIN_SERVERS, SERVER_NAMES, START_SERVERS } from '../engine/labs/hashing.ts'
import { labs, type LabId } from '../engine/labs/index.ts'
import type { LabTest } from '../engine/labs/types.ts'
import type { CodeError } from '../engine/logic/types.ts'
import { starters } from '../labs/index.ts'
import { runInSandbox, type SandboxResult } from '../sandbox/host.ts'
import { readLab, saveLab } from './persistence.ts'

export type LabRun = { code: string } & (
  | { kind: 'judged'; tests: LabTest[]; answers: unknown }
  | { kind: 'error'; error: CodeError }
  | { kind: 'stopped'; why: string }
)

export interface LabSlot {
  /** Null until the saved code has been read. */
  code: string | null
  saveState: 'saved' | 'saving' | 'off'
  running: boolean
  last: LabRun | null
}

const fresh: LabSlot = { code: null, saveState: 'saved', running: false, last: null }

interface LabState {
  slots: Partial<Record<LabId, LabSlot>>
  /** The hashing lab: servers on screen, and how many there were before. */
  servers: number
  previous: number | null
  load: (id: LabId) => Promise<void>
  setCode: (id: LabId, code: string) => void
  run: (id: LabId) => Promise<void>
  resize: (by: 1 | -1) => void
}

function reportOf(id: LabId, code: string, result: SandboxResult): LabRun {
  if (result.kind === 'timeout') {
    const why = 'Your code ran too long and was stopped. Look for a loop that never ends.'
    return { code, kind: 'stopped', why }
  }
  if (result.kind === 'crashed') {
    return { code, kind: 'stopped', why: `The run stopped: ${result.message}` }
  }
  if (result.kind === 'labbed') {
    const { answers, error } = result.result
    if (error) return { code, kind: 'error', error }
    // The code shares the worker, so what comes back is checked before it counts.
    const judged = labs[id].judge(answers)
    if (judged) return { code, kind: 'judged', ...judged }
  }
  return { code, kind: 'stopped', why: 'The run stopped: the sandbox sent the wrong results.' }
}

export const useLabStore = create<LabState>()((set, get) => {
  const slot = (id: LabId) => get().slots[id] ?? fresh
  const change = (id: LabId, changes: Partial<LabSlot>) =>
    set({ slots: { ...get().slots, [id]: { ...slot(id), ...changes } } })

  return {
    slots: {},
    servers: START_SERVERS,
    previous: null,

    load: async (id) => {
      if (slot(id).code !== null) return
      try {
        const saved = await readLab(id)
        if (slot(id).code === null) change(id, { code: saved ?? starters[id] })
      } catch {
        change(id, { code: starters[id], saveState: 'off' })
      }
    },

    setCode: (id, code) => {
      change(id, { code })
      if (slot(id).saveState === 'off') return
      change(id, { saveState: 'saving' })
      saveLab(id, code).then(
        () => {
          if (slot(id).code === code) change(id, { saveState: 'saved' })
        },
        () => change(id, { saveState: 'off' }),
      )
    },

    run: async (id) => {
      const { code, running } = slot(id)
      if (code === null || running) return
      change(id, { running: true })
      const result = await runInSandbox({ kind: 'lab', lab: id, seed: 1, code })
      change(id, { running: false, last: reportOf(id, code, result) })
    },

    resize: (by) => {
      const { servers } = get()
      const next = Math.min(Math.max(servers + by, MIN_SERVERS), SERVER_NAMES.length)
      if (next !== servers) set({ servers: next, previous: servers })
    },
  }
})

export const useLabSlot = (id: LabId) => useLabStore((state) => state.slots[id] ?? fresh)

/** The code as it stands in a lab, whether or not that lab has been opened. */
export async function labCode(id: LabId): Promise<string> {
  const open = useLabStore.getState().slots[id]?.code
  if (open !== undefined && open !== null) return open
  try {
    return (await readLab(id)) ?? starters[id]
  } catch {
    return starters[id]
  }
}

/** What the code answered the last time it was run and judged. */
export function useAnswers<Answers>(id: LabId): Answers | null {
  const last = useLabSlot(id).last
  return last?.kind === 'judged' ? (last.answers as Answers) : null
}
