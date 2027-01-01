import { create } from 'zustand'
import { buildJob } from '../engine/logic/job.ts'
import { judge, type Verdict } from '../engine/logic/judge.ts'
import type { RequestRun, Scenario } from '../engine/logic/types.ts'
import { runInSandbox, timeLimitMs, type SandboxResult } from '../sandbox/host.ts'
import { scenarioOf } from '../scenarios/index.ts'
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

export function failureText(result: SandboxResult, { tests }: Scenario, limitMs: number): string {
  if (result.kind === 'crashed') return `The run stopped: ${result.message}`
  if (result.kind !== 'timeout') return 'The run stopped: the sandbox sent the wrong results.'
  const test = result.test === undefined ? undefined : tests[result.test]
  const during = test ? ` during “${test.name}”` : ''
  return `Stopped after ${limitMs / 1000} seconds: ${result.component ?? 'the code'} didn't finish${during}. Look for a loop that never ends.`
}

function outcome(result: SandboxResult, scenario: Scenario, limitMs: number) {
  if (result.kind !== 'done') {
    return { results: null, failure: failureText(result, scenario, limitMs) }
  }
  if (result.runs.length !== scenario.tests.length) {
    return { results: null, failure: 'The run stopped: the sandbox lost some results.' }
  }
  const results = scenario.tests.map((test, i) => {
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
      const scenario = scenarioOf(project)
      set({ running: true, failure: null })
      const job = buildJob(project, scenario)
      const result = await runInSandbox(job)
      // The canvas may have changed while it ran; these results belong to the other one.
      if (useDesignStore.getState().project.scenarioId !== project.scenarioId) {
        set({ running: false })
        return
      }
      const limitMs = timeLimitMs(job.language)
      set({ running: false, ranSignature: signature, ...outcome(result, scenario, limitMs) })
    })
  },
}))

// Each canvas has its own results.
useDesignStore.subscribe(({ project }, before) => {
  if (project.scenarioId !== before.project.scenarioId) {
    useRunStore.setState({ results: null, failure: null, ranSignature: null })
  }
})
