// What every lab has: a function the learner writes, the questions put to it,
// and how the answers are judged. The code itself is loaded by whoever runs it.
import type { z } from 'zod'
import type { CodeError } from '../logic/types.ts'

export interface LabTest {
  name: string
  passed: boolean
  detail: string
}

export type LabFunction = (...args: unknown[]) => unknown

export interface Lab {
  /** The function the learner's code has to define. */
  entry: string
  /** What the code may call besides, by name. */
  helpers: Record<string, unknown>
  /**
   * Puts every question to the code and returns what it said, as plain data.
   * `load` gives a fresh copy of the function, with nothing remembered.
   */
  ask: (load: () => LabFunction, onStep: (step: number) => void) => unknown
  /** Judges what came back from the sandbox. Null if it isn't what ask returns. */
  judge: (raw: unknown) => { answers: unknown; tests: LabTest[] } | null
}

interface LabDefinition<Answers> {
  entry: string
  helpers?: Record<string, unknown>
  ask: (load: () => LabFunction, onStep: (step: number) => void) => Answers
  schema: z.ZodType<Answers>
  judge: (answers: Answers) => LabTest[]
}

export function defineLab<Answers>(definition: LabDefinition<Answers>): Lab {
  const { entry, helpers = {}, ask, schema, judge } = definition
  return {
    entry,
    helpers,
    ask,
    judge: (raw) => {
      const parsed = schema.safeParse(raw)
      return parsed.success ? { answers: parsed.data, tests: judge(parsed.data) } : null
    },
  }
}

export interface LabJob<Id extends string = string> {
  kind: 'lab'
  /** JavaScript when left out. */
  language?: 'python'
  lab: Id
  seed: number
  code: string
}

export interface LabResult {
  answers: unknown
  error: CodeError | null
}

export interface LabHost {
  load: (code: string, entry: string, helpers: Record<string, unknown>) => LabFunction
  lineOf: (error: unknown) => number | null
  /** A step is starting, so a slow run can be told from a stuck one. */
  onStep?: (step: number) => void
}

export function runLab(lab: Lab, code: string, host: LabHost): LabResult {
  try {
    const load = () => host.load(code, lab.entry, lab.helpers)
    return { answers: lab.ask(load, host.onStep ?? (() => {})), error: null }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return {
      answers: null,
      error: { component: lab.entry, line: host.lineOf(error), message },
    }
  }
}
