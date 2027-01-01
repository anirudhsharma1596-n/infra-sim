// The stars check of the design in view.
import { create } from 'zustand'
import type { Scenario } from '../engine/logic/types.ts'
import type { Project } from '../engine/project.ts'
import { judgedProject, judgeStars, type Runners, type StarResult } from '../engine/stars.ts'
import { runInSandbox, timeLimitMs } from '../sandbox/host.ts'
import { scenarioOf } from '../scenarios/index.ts'
import { useDesignStore } from './designStore.ts'
import { calculate, failureText as loadFailureText } from './loadStore.ts'
import { useProgressStore } from './progressStore.ts'
import { useReviewStore } from './reviewStore.ts'
import { failureText as testFailureText } from './runStore.ts'
import { loadSignature } from './signature.ts'

/** What a check depends on. The traffic and failures set on the Load tab don't count. */
export const starsSignature = (project: Project) =>
  loadSignature(judgedProject(project, scenarioOf(project)))

function runners(scenario: Scenario): Runners {
  return {
    tests: async (job) => {
      const result = await runInSandbox(job)
      if (result.kind === 'done') return result.runs
      throw new Error(testFailureText(result, scenario, timeLimitMs(job.language)))
    },
    profile: async (job) => {
      const result = await runInSandbox(job)
      if (result.kind === 'profiled') return result
      throw new Error(loadFailureText(result, timeLimitMs(job.language)))
    },
    load: calculate,
  }
}

interface StarsState {
  checking: boolean
  /** The last check, and the design it was of. */
  last: { result: StarResult; signature: string } | null
  /** Why a check stopped without a result. */
  failure: string | null
  check: () => Promise<void>
}

export const useStarsStore = create<StarsState>()((set, get) => ({
  checking: false,
  last: null,
  failure: null,

  check: async () => {
    if (get().checking) return
    await useReviewStore.getState().guard(async () => {
      const { project } = useDesignStore.getState()
      const scenario = scenarioOf(project)
      const signature = starsSignature(project)
      set({ checking: true, failure: null })
      /** The canvas may have changed while it ran; the result belongs to the other one. */
      const moved = () => useDesignStore.getState().project.scenarioId !== project.scenarioId
      try {
        const result = await judgeStars(project, scenario, runners(scenario))
        useProgressStore.getState().checked(project.scenarioId, result.stars)
        set(moved() ? { checking: false } : { checking: false, last: { result, signature } })
      } catch (error) {
        const failure = error instanceof Error ? error.message : String(error)
        set(moved() ? { checking: false } : { checking: false, last: null, failure })
      }
    }, 'details')
  },
}))

// Each canvas has its own check.
useDesignStore.subscribe(({ project }, before) => {
  if (project.scenarioId !== before.project.scenarioId) {
    useStarsStore.setState({ last: null, failure: null })
  }
})
