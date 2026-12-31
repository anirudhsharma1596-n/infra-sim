import { create } from 'zustand'
import { buildJob } from '../engine/logic/job.ts'
import { judge, type Verdict } from '../engine/logic/judge.ts'
import type { RequestRun } from '../engine/logic/types.ts'
import { runInSandbox, TIMEOUT_MS, type SandboxResult } from '../sandbox/host.ts'
import { streaming } from '../scenarios/streaming/index.ts'
import { useDesignStore } from './designStore.ts'
import { unreviewedIds, useReviewStore } from './reviewStore.ts'
import { designSignature } from './signature.ts'

export type TestResult = Verdict & { run: RequestRun }

interface RunState {
  running: boolean
  results: TestResult[] | null
  /** Why a run stopped without any results. */
  failure: string | null
  ranSignature: string | null
  run: () => Promise<void>
}

function failureText(result: SandboxResult): string {
  if (result.kind === 'crashed') return `The run stopped: ${result.message}`
  if (result.kind !== 'timeout') return 'The run stopped: the sandbox sent the wrong results.'
  const test = result.test === undefined ? undefined : streaming.tests[result.test]
  const during = test ? ` during “${test.name}”` : ''
  return `Stopped after ${TIMEOUT_MS / 1000} seconds: ${result.component ?? 'the code'} didn't finish${during}. Look for a loop that never ends.`
}

function outcome(result: SandboxResult) {
  if (result.kind !== 'done') return { results: null, failure: failureText(result) }
  if (result.runs.length !== streaming.tests.length) {
    return { results: null, failure: 'The run stopped: the sandbox lost some results.' }
  }
  const results = streaming.tests.map((test, i) => {
    const run = result.runs[i]!
    return { ...judge(test, run), run }
  })
  return { results, failure: null }
}

export const useRunStore = create<RunState>()((set, get) => ({
  running: false,
  results: null,
  failure: null,
  ranSignature: null,

  run: async () => {
    if (get().running) return
    // Old results mustn't sit beside a question about new code.
    if (unreviewedIds().length > 0) set({ results: null, failure: null })

    await useReviewStore.getState().guard(async () => {
      const { project } = useDesignStore.getState()
      const signature = designSignature(project)
      set({ running: true, failure: null })
      const result = await runInSandbox(buildJob(project, streaming))
      set({ running: false, ranSignature: signature, ...outcome(result) })
    })
  },
}))
