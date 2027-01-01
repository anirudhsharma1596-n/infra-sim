// The coach: what the app finds wrong with the design, and the model's
// explanation of it. Neither is saved.
import { create } from 'zustand'
import { components } from '../catalog/index.ts'
import { setupOf } from '../catalog/setup.ts'
import { componentTypes } from '../catalog/types.ts'
import { explain, type Context, type Explanation } from '../coach/explain.ts'
import { ModelError, provider } from '../coach/model.ts'
import { findIssues, type Finding } from '../engine/coach.ts'
import { designOf } from '../engine/logic/job.ts'
import type { Project } from '../engine/project.ts'
import { scenarioOf } from '../scenarios/index.ts'
import { useDesignStore } from './designStore.ts'
import { useLoadStore, type LoadRun } from './loadStore.ts'
import { useReviewStore } from './reviewStore.ts'
import { useRunStore, type TestResult } from './runStore.ts'
import { designSignature, loadSignature } from './signature.ts'

const ANSWER_LIMIT_MS = 180_000

interface Ran {
  results: TestResult[] | null
  testsSignature: string | null
  latest: LoadRun | null
  loadSignature: string | null
}

/** The findings, and which runs they could be drawn from. */
export function coachingOf(project: Project, ran: Ran) {
  const scenario = scenarioOf(project)
  // Results from an earlier design say nothing about this one.
  const results = ran.testsSignature === designSignature(project) ? ran.results : null
  // Nor does a run that was changed by hand while it played.
  const load =
    ran.latest && !ran.latest.live && ran.loadSignature === loadSignature(project)
      ? ran.latest.result
      : null
  const setups = project.nodes.map((node) => ({ id: node.id, ...setupOf(project, node) }))

  const findings = findIssues({
    nodes: project.nodes,
    edges: project.edges,
    models: Object.fromEntries(setups.map(({ id, model }) => [id, model])),
    warnings: setups.flatMap(({ id, warnings }) =>
      (warnings ?? []).map((text) => ({ node: id, text })),
    ),
    tests:
      results?.map(({ passed, reason, run }, i) => ({
        name: scenario.tests[i]!.name,
        passed,
        reason,
        run,
      })) ?? null,
    load,
    maxErrorRate: scenario.load.maxErrorRate,
  })

  return { findings, tested: results !== null, loaded: load !== null }
}

function contextOf(project: Project): Context {
  const scenario = scenarioOf(project)
  return {
    challenge: { title: scenario.title, brief: scenario.brief },
    notes: [
      ...(scenario.requestNotes ?? []),
      ...project.nodes.flatMap(({ id, type }) => {
        const note = scenario.notes[type]
        return note ? [`${id}: ${note}`] : []
      }),
    ],
    nodes: designOf(project, scenario).nodes.map(({ id, type, code }) => ({
      id,
      label: components[type].label,
      code: code || null,
    })),
    edges: project.edges,
    components: componentTypes
      .filter((type) => type !== 'users')
      .map((type) => components[type].label),
    language: project.language === 'python' ? 'Python' : 'JavaScript',
  }
}

/** Which findings an explanation was written for. */
export const keyOf = (findings: Finding[]) =>
  JSON.stringify(findings.map(({ title, detail }) => [title, detail]))

/** Runs the tests and the load test, so there is something to judge. */
export const checkDesign = () =>
  useReviewStore.getState().guard(async () => {
    await useRunStore.getState().run()
    await useLoadStore.getState().run()
  })

interface CoachState {
  asking: boolean
  askedFor: string | null
  explanations: (Explanation | null)[] | null
  failure: string | null
  ask: (findings: Finding[]) => Promise<void>
  stop: () => void
}

let asking: AbortController | undefined

export const useCoachStore = create<CoachState>()((set) => ({
  asking: false,
  askedFor: null,
  explanations: null,
  failure: null,

  ask: async (findings) => {
    asking?.abort()
    const mine = (asking = new AbortController())
    const limit = AbortSignal.timeout(ANSWER_LIMIT_MS)
    const context = contextOf(useDesignStore.getState().project)
    set({ asking: true, askedFor: keyOf(findings), explanations: null, failure: null })
    try {
      const explanations = await explain(
        provider,
        context,
        findings,
        AbortSignal.any([mine.signal, limit]),
      )
      if (asking === mine) set({ asking: false, explanations })
    } catch (error) {
      // Stopped by the learner, or overtaken by a newer question.
      if (asking !== mine || mine.signal.aborted) return
      set({
        asking: false,
        failure: limit.aborted
          ? `${provider.name} took too long. Try again.`
          : error instanceof ModelError
            ? error.message
            : `Asking ${provider.name} failed: ${String(error)}`,
      })
    }
  },

  stop: () => {
    asking?.abort()
    set({ asking: false })
  },
}))

// Another canvas has its own findings.
useDesignStore.subscribe(({ project }, before) => {
  if (project.scenarioId === before.project.scenarioId) return
  asking?.abort()
  useCoachStore.setState({ asking: false, askedFor: null, explanations: null, failure: null })
})
