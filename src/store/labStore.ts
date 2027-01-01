// The labs: the code being written in each and what its last run found. They are
// kept apart from the design on the canvas.
import { create } from 'zustand'
import { MIN_SERVERS, SERVER_NAMES, START_SERVERS } from '../engine/labs/hashing.ts'
import { labs, type LabId } from '../engine/labs/index.ts'
import type { LabTest } from '../engine/labs/types.ts'
import type { CodeError } from '../engine/logic/types.ts'
import type { Language } from '../engine/project.ts'
import { starterFor } from '../labs/index.ts'
import { runInSandbox, type SandboxResult } from '../sandbox/host.ts'
import { useLanguageStore } from './languageStore.ts'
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

/** Each language has its own code and results. It is also the name it is saved under. */
const slotKey = (id: LabId, language: Language) =>
  language === 'python' ? (`${id}:python` as const) : id
type SlotKey = ReturnType<typeof slotKey>

interface LabState {
  slots: Partial<Record<SlotKey, LabSlot>>
  /** The hashing lab: servers on screen, and how many there were before. */
  servers: number
  previous: number | null
  load: (id: LabId, language: Language) => Promise<void>
  setCode: (id: LabId, language: Language, code: string) => void
  run: (id: LabId, language: Language) => Promise<void>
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
  const slot = (key: SlotKey) => get().slots[key] ?? fresh
  const change = (key: SlotKey, changes: Partial<LabSlot>) =>
    set({ slots: { ...get().slots, [key]: { ...slot(key), ...changes } } })

  return {
    slots: {},
    servers: START_SERVERS,
    previous: null,

    load: async (id, language) => {
      const key = slotKey(id, language)
      if (slot(key).code !== null) return
      try {
        const saved = await readLab(key)
        if (slot(key).code === null) change(key, { code: saved ?? starterFor(id, language) })
      } catch {
        change(key, { code: starterFor(id, language), saveState: 'off' })
      }
    },

    setCode: (id, language, code) => {
      const key = slotKey(id, language)
      change(key, { code })
      if (slot(key).saveState === 'off') return
      change(key, { saveState: 'saving' })
      saveLab(key, code).then(
        () => {
          if (slot(key).code === code) change(key, { saveState: 'saved' })
        },
        () => change(key, { saveState: 'off' }),
      )
    },

    run: async (id, language) => {
      const key = slotKey(id, language)
      const { code, running } = slot(key)
      if (code === null || running) return
      change(key, { running: true })
      const result = await runInSandbox({
        kind: 'lab',
        lab: id,
        seed: 1,
        code,
        ...(language === 'python' && { language }),
      })
      change(key, { running: false, last: reportOf(id, code, result) })
    },

    resize: (by) => {
      const { servers } = get()
      const next = Math.min(Math.max(servers + by, MIN_SERVERS), SERVER_NAMES.length)
      if (next !== servers) set({ servers: next, previous: servers })
    },
  }
})

/** A lab in the language now picked. */
export function useLabSlot(id: LabId) {
  const language = useLanguageStore((state) => state.preferred)
  return useLabStore((state) => state.slots[slotKey(id, language)] ?? fresh)
}

/** The code as it stands in a lab, whether or not that lab has been opened. */
export async function labCode(id: LabId, language: Language): Promise<string> {
  const key = slotKey(id, language)
  const open = useLabStore.getState().slots[key]?.code
  if (open !== undefined && open !== null) return open
  try {
    return (await readLab(key)) ?? starterFor(id, language)
  } catch {
    return starterFor(id, language)
  }
}

/** What the code answered the last time it was run and judged. */
export function useAnswers<Answers>(id: LabId): Answers | null {
  const last = useLabSlot(id).last
  return last?.kind === 'judged' ? (last.answers as Answers) : null
}
