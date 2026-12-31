import { create } from 'zustand'
import { buildLoadInput, buildProfileJob } from '../engine/load/job.ts'
import type { LoadInput, LoadResult } from '../engine/load/types.ts'
import type { Project } from '../engine/project.ts'
import { runInSandbox, TIMEOUT_MS, type SandboxResult } from '../sandbox/host.ts'
import { streaming } from '../scenarios/streaming/index.ts'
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

function failureText(result: SandboxResult): string {
  if (result.kind === 'crashed') return `The load test stopped: ${result.message}`
  if (result.kind !== 'timeout') return 'The load test stopped: the sandbox sent the wrong results.'
  return `Stopped: ${result.component ?? 'the code'} didn't finish within ${TIMEOUT_MS / 1000} seconds, or took too long over all. Look for a loop that never ends.`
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
    stop()
    set({ running: true, failure: null })
    const failed = (failure: string) =>
      set({ running: false, latest: null, failure, ranSignature: signature })

    const sandbox = await runInSandbox(buildProfileJob(project, streaming))
    if (sandbox.kind !== 'profiled') return failed(failureText(sandbox))
    const expected = streaming.load.requests.map((request) => request.name)
    if (sandbox.profiles.map((profile) => profile.name).join() !== expected.join()) {
      return failed('The load test stopped: the sandbox lost some results.')
    }
    try {
      const result = await calculate(buildLoadInput(project, streaming, sandbox.profiles))
      // Show the worst second if anything failed, else the busiest one, late
      // enough for queues to have built.
      const worst = result.ticks.reduce(
        (best, tick) => (tick.errorRate > result.ticks[best]!.errorRate ? tick.second : best),
        0,
      )
      const busiest =
        result.ticks[worst]!.errorRate > streaming.load.maxErrorRate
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
