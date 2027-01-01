import { create } from 'zustand'
import { buildLoadInput, buildProfileJob } from '../engine/load/job.ts'
import type { LiveChange, LoadInput, LoadResult } from '../engine/load/types.ts'
import { MAX_DURATION_S, type Failure, type Project } from '../engine/project.ts'
import { runInSandbox, timeLimitMs, type SandboxResult } from '../sandbox/host.ts'
import { scenarioOf } from '../scenarios/index.ts'
import { useDesignStore } from './designStore.ts'
import { useDockStore } from './dockStore.ts'
import { unreviewedIds, useReviewStore } from './reviewStore.ts'
import { loadSignature } from './signature.ts'

export interface LoadRun {
  result: LoadResult
  traffic: Project['traffic']
  /** Changed by hand while it played. */
  live?: boolean
}

/** A run that is played as it goes, and can be changed on the way. */
export interface LiveRun {
  /** The design as it was at the start, without what was done while playing. */
  input: LoadInput
  traffic: Project['traffic']
  /** What was broken while playing. */
  failures: Failure[]
  changes: LiveChange[]
  /** The whole run with both. Only the seconds already played are shown. */
  result: LoadResult
  speed: Speed
  /** Playing waits, so that a second once shown never changes. */
  calculating: boolean
}

/** Simulated seconds for each real one. */
export type Speed = 1 | 5 | 20
export const SPEEDS: Speed[] = [1, 5, 20]
const DEFAULT_SPEED: Speed = 5

/** How long each simulated second is shown when playing back a finished run. */
const PLAY_MS = 150

type New<T> = T extends unknown ? Omit<T, 'atS'> : never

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
  live: LiveRun | null
  run: () => Promise<void>
  startLive: () => Promise<void>
  /** Ends the live run, keeping the results of what was played. */
  stopLive: () => Promise<void>
  setSpeed: (speed: Speed) => void
  /** Traffic and servers, from the next second. */
  change: (change: New<LiveChange>) => void
  /** Breaks something from the next second, until it is fixed. */
  breakNow: (kind: Failure['kind'], target: string) => void
  /** Puts right what was broken, by its place in `live.failures`. */
  fix: (index: number) => void
  keep: () => void
  forget: () => void
  showSecond: (second: number) => void
  togglePlay: () => void
}

export function calculate(input: LoadInput): Promise<LoadResult> {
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

export function failureText(result: SandboxResult, limitMs: number): string {
  if (result.kind === 'crashed') return `The load test stopped: ${result.message}`
  if (result.kind !== 'timeout') return 'The load test stopped: the sandbox sent the wrong results.'
  return `Stopped: ${result.component ?? 'the code'} didn't finish within ${limitMs / 1000} seconds, or took too long over all. Look for a loop that never ends.`
}

let timer: ReturnType<typeof setInterval> | undefined
/** Only the latest calculation of a live run counts. */
let version = 0

/** The live run's input, with what was done while it played. */
const withLive = (live: LiveRun, untilS?: number): LoadInput => ({
  ...live.input,
  failures: [...(live.input.failures ?? []), ...live.failures],
  changes: live.changes,
  ...(untilS !== undefined && { untilS }),
})

export const useLoadStore = create<LoadState>()((set, get) => {
  const stop = () => {
    clearInterval(timer)
    set({ playing: false })
  }

  /** Moves on a second at a time, through the live run or the finished one. */
  function play() {
    clearInterval(timer)
    const speed = get().live?.speed
    set({ playing: true })
    timer = setInterval(
      () => {
        const { live, latest, second } = get()
        if (live?.calculating) return
        const result = live?.result ?? latest?.result
        if (!result) return stop()
        const last = result.ticks.length - 1
        set({ second: Math.min(second + 1, last) })
        if (second + 1 < last) return
        if (live) void get().stopLive()
        else stop()
      },
      speed ? 1000 / speed : PLAY_MS,
    )
  }

  /** Forgets the live run, and any calculation still on its way. */
  function drop() {
    version++
    stop()
    set({ live: null })
  }

  /** Runs the code to find the paths requests take, then builds the load run. */
  async function prepare(durationS?: number) {
    const { project } = useDesignStore.getState()
    const signature = loadSignature(project)
    const scenario = scenarioOf(project)
    drop()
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
      return void failed('There are no requests to send. Add one on the Requests tab.')
    }
    const job = buildProfileJob(project, scenario)
    const sandbox = await runInSandbox(job)
    if (sandbox.kind !== 'profiled') {
      return void failed(failureText(sandbox, timeLimitMs(job.language)))
    }
    const expected = scenario.load.requests.map((request) => request.name)
    if (sandbox.profiles.map((profile) => profile.name).join() !== expected.join()) {
      return void failed('The load test stopped: the sandbox lost some results.')
    }
    const traffic = durationS ? { ...project.traffic, durationS } : project.traffic
    const input = buildLoadInput(
      { ...project, traffic },
      scenario,
      sandbox.profiles,
      sandbox.policies,
    )
    return { input, traffic, signature, scenario, moved, failed }
  }

  async function execute() {
    const run = await prepare()
    if (!run) return
    try {
      const result = await calculate(run.input)
      if (run.moved()) return set({ running: false })
      // Show the worst second if anything failed, else the busiest one, late
      // enough for queues to have built.
      const worst = result.ticks.reduce(
        (best, tick) => (tick.errorRate > result.ticks[best]!.errorRate ? tick.second : best),
        0,
      )
      const busiest =
        result.ticks[worst]!.errorRate > run.scenario.load.maxErrorRate
          ? worst
          : result.ticks.reduce(
              (best, tick) => (tick.offered >= result.ticks[best]!.offered ? tick.second : best),
              0,
            )
      set({
        running: false,
        latest: { result, traffic: run.traffic },
        ranSignature: run.signature,
        second: busiest,
      })
    } catch (error) {
      run.failed(`The load test stopped: ${String(error)}`)
    }
  }

  async function executeLive() {
    const run = await prepare(MAX_DURATION_S)
    if (!run) return
    try {
      const result = await calculate(run.input)
      // The design may have been changed while it was getting ready.
      if (loadSignature(useDesignStore.getState().project) !== run.signature) {
        return set({ running: false })
      }
      set({
        running: false,
        latest: null,
        ranSignature: run.signature,
        second: 0,
        live: {
          input: run.input,
          // The signature is of the project as it is, so its own length is kept.
          traffic: useDesignStore.getState().project.traffic,
          failures: [],
          changes: [],
          result,
          speed: DEFAULT_SPEED,
          calculating: false,
        },
      })
      play()
    } catch (error) {
      run.failed(`The live run stopped: ${String(error)}`)
    }
  }

  async function guarded(execute: () => Promise<unknown>) {
    if (get().running) return
    if (unreviewedIds().length > 0) {
      drop()
      set({ latest: null, failure: null })
    }
    await useReviewStore.getState().guard(async () => void (await execute()))
  }

  /** Works the live run out again with something changed. */
  async function recalculate(changed: Partial<Pick<LiveRun, 'failures' | 'changes'>>) {
    const { live } = get()
    if (!live) return
    const next = { ...live, ...changed, calculating: true }
    const mine = ++version
    set({ live: next })
    try {
      const result = await calculate(withLive(next))
      const now = get().live
      if (mine === version && now) set({ live: { ...now, result, calculating: false } })
    } catch (error) {
      if (mine !== version) return
      drop()
      set({ failure: `The live run stopped: ${String(error)}` })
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
    live: null,

    run: () => guarded(execute),
    startLive: () => guarded(executeLive),

    stopLive: async () => {
      const { live, second } = get()
      if (!live) return
      stop()
      const mine = ++version
      set({ live: { ...live, calculating: true } })
      try {
        const result = await calculate(withLive(live, second + 1))
        if (mine !== version) return
        const rps = Math.max(...result.ticks.map((tick) => tick.offered))
        const traffic = { ...live.traffic, rps, durationS: result.ticks.length }
        set({
          live: null,
          latest: { result, traffic, live: true },
          second: result.ticks.length - 1,
        })
      } catch (error) {
        if (mine !== version) return
        drop()
        set({ failure: `The live run stopped: ${String(error)}` })
      }
    },

    setSpeed: (speed) => {
      const { live, playing } = get()
      if (!live) return
      set({ live: { ...live, speed } })
      if (playing) play()
    },

    change: (change) => {
      const { live, second } = get()
      if (!live) return
      const atS = second + 1
      // A slider moved twice in one second only counts where it ended.
      const kept = live.changes.filter(
        (other) => !(change.kind === 'traffic' && other.kind === 'traffic' && other.atS === atS),
      )
      void recalculate({ changes: [...kept, { ...change, atS }] })
    },

    breakNow: (kind, target) => {
      const { live, second } = get()
      const atS = second + 1
      if (!live || atS >= MAX_DURATION_S) return
      const failure = { kind, target, atS, forS: MAX_DURATION_S - atS }
      void recalculate({ failures: [...live.failures, failure] })
    },

    fix: (index) => {
      const { live, second } = get()
      if (!live?.failures[index]) return
      // Broken up to the second on screen, and no longer.
      const failures = live.failures.flatMap((failure, i) => {
        if (i !== index) return [failure]
        const forS = second + 1 - failure.atS
        return forS > 0 ? [{ ...failure, forS }] : []
      })
      void recalculate({ failures })
    },

    keep: () => set({ kept: get().latest }),
    forget: () => set({ kept: null }),

    showSecond: (second) => {
      stop()
      set({ second })
    },

    togglePlay: () => {
      const { playing, latest, live, second } = get()
      if (playing) return stop()
      if (live) return play()
      if (!latest) return
      const last = latest.result.ticks.length - 1
      if (second >= last) set({ second: 0 })
      play()
    },
  }
})

// Each canvas has its own results. A live run is of one design, so changing it ends it.
useDesignStore.subscribe(({ project }, before) => {
  const { live, ranSignature } = useLoadStore.getState()
  if (project.scenarioId === before.project.scenarioId) {
    if (!live || project === before.project || loadSignature(project) === ranSignature) return
    version++
    clearInterval(timer)
    useLoadStore.setState({
      live: null,
      playing: false,
      ranSignature: null,
      failure: 'The live run stopped because the design or its traffic changed.',
    })
    return
  }
  version++
  clearInterval(timer)
  useLoadStore.setState({
    live: null,
    latest: null,
    kept: null,
    failure: null,
    ranSignature: null,
    second: 0,
    playing: false,
  })
})

// Nobody is watching a live run from another tab, so it waits.
useDockStore.subscribe(({ tab }) => {
  const { live, playing, togglePlay } = useLoadStore.getState()
  if (live && playing && tab !== 'load') togglePlay()
})
