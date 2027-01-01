import { create } from 'zustand'
import { buildLoadInput, buildProfileJob } from '../engine/load/job.ts'
import type { LoadInput, LoadResult } from '../engine/load/types.ts'
import type { Project } from '../engine/project.ts'
import { runInSandbox, timeLimitMs, type SandboxResult } from '../sandbox/host.ts'
import { scenarioOf } from '../scenarios/index.ts'
import { useDesignStore } from './designStore.ts'
import { unreviewedIds, useReviewStore } from './reviewStore.ts'
import { loadSignature } from './signature.ts'

export interface LoadRun {
  result: LoadResult
  traffic: Project['traffic']
}

/** How long each simulated second is shown when playing. */
const PLAY_MS = 150

interface LoadState {
  running: boolean
  latest: LoadRun | null
  /** A run set aside to compare the latest one with. */
  kept: LoadRun | null
  failure: string | null
  ranSignature: string | null
  /** The simulated second shown on the canvas. */
  second: number
  playing: boolean
  run: () => Promise<void>
  keep: () => void
  forget: () => void
  showSecond: (second: number) => void
  togglePlay: () => void
}

function calculate(input: LoadInput): Promise<LoadResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./load.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (event: MessageEvent<LoadResult>) => {
      worker.terminate()
      resolve(event.data)
    }
    worker.onerror = (event) => {
      worker.terminate()
      reject(new Error(event.message))
    }
    worker.postMessage(input)
  })
}

function failureText(result: SandboxResult, limitMs: number): string {
  if (result.kind === 'crashed') return `The load test stopped: ${result.message}`
  if (result.kind !== 'timeout') return 'The load test stopped: the sandbox sent the wrong results.'
  return `Stopped: ${result.component ?? 'the code'} didn't finish within ${limitMs / 1000} seconds, or took too long over all. Look for a loop that never ends.`
}

let timer: ReturnType<typeof setInterval> | undefined

export const useLoadStore = create<LoadState>()((set, get) => {
  const stop = () => {
    clearInterval(timer)
    set({ playing: false })
  }

  async function execute() {
    const { project } = useDesignStore.getState()
    const signature = loadSignature(project)
    const scenario = scenarioOf(project)
    stop()
    set({ running: true, failure: null })
    /** The canvas may have changed while it ran; the results belong to the other one. */
    const moved = () => useDesignStore.getState().project.scenarioId !== project.scenarioId
    const failed = (failure: string) =>
      set(
        moved()
          ? { running: false }
          : { running: false, latest: null, failure, ranSignature: signature },
      )

    if (scenario.load.requests.length === 0) {
      return failed('There are no requests to send. Add one on the Requests tab.')
    }
    const job = buildProfileJob(project, scenario)
    const sandbox = await runInSandbox(job)
    if (sandbox.kind !== 'profiled') {
      return failed(failureText(sandbox, timeLimitMs(job.language)))
    }
    const expected = scenario.load.requests.map((request) => request.name)
    if (sandbox.profiles.map((profile) => profile.name).join() !== expected.join()) {
      return failed('The load test stopped: the sandbox lost some results.')
    }
    try {
      const result = await calculate(
        buildLoadInput(project, scenario, sandbox.profiles, sandbox.policies),
      )
      if (moved()) return set({ running: false })
      // Show the worst second if anything failed, else the busiest one, late
      // enough for queues to have built.
      const worst = result.ticks.reduce(
        (best, tick) => (tick.errorRate > result.ticks[best]!.errorRate ? tick.second : best),
        0,
      )
      const busiest =
        result.ticks[worst]!.errorRate > scenario.load.maxErrorRate
          ? worst
          : result.ticks.reduce(
              (best, tick) => (tick.offered >= result.ticks[best]!.offered ? tick.second : best),
              0,
            )
      set({
        running: false,
        latest: { result, traffic: project.traffic },
        ranSignature: signature,
        second: busiest,
      })
    } catch (error) {
      failed(`The load test stopped: ${String(error)}`)
    }
  }

  return {
    running: false,
    latest: null,
    kept: null,
    failure: null,
    ranSignature: null,
    second: 0,
    playing: false,

    run: async () => {
      if (get().running) return
      if (unreviewedIds().length > 0) {
        stop()
        set({ latest: null, failure: null })
      }
      await useReviewStore.getState().guard(execute)
    },

    keep: () => set({ kept: get().latest }),
    forget: () => set({ kept: null }),

    showSecond: (second) => {
      stop()
      set({ second })
    },

    togglePlay: () => {
      const { playing, latest, second } = get()
      if (playing) return stop()
      if (!latest) return
      const last = latest.result.ticks.length - 1
      set({ playing: true, second: second >= last ? 0 : second })
      clearInterval(timer)
      timer = setInterval(() => {
        const next = get().second + 1
        if (next >= last) stop()
        set({ second: Math.min(next, last) })
      }, PLAY_MS)
    },
  }
})

// Each canvas has its own results.
useDesignStore.subscribe(({ project }, before) => {
  if (project.scenarioId === before.project.scenarioId) return
  clearInterval(timer)
  useLoadStore.setState({
    latest: null,
    kept: null,
    failure: null,
    ranSignature: null,
    second: 0,
    playing: false,
  })
})
