// Runs the canvas once in the sandbox, then plays the moves back one by one.
import { create } from 'zustand'
import { runInSandbox } from '../../sandbox/host.ts'
import { nameOf, startProblem, wireId } from '../engine/design.ts'
import type { Block, BlockState, DsaError, DsaResult, Used } from '../engine/types.ts'
import { parseValues, show } from '../engine/values.ts'
import { useDsaStore } from './dsaStore.ts'

export type Speed = 1 | 2 | 0.5

/** What a block shows before anything has happened. */
export function startState(block: Pick<Block, 'kind' | 'setting'>): BlockState {
  const vars =
    block.kind === 'code'
      ? block.setting.split(/[;\n]|,(?![^([{]*[)\]}])/).flatMap((part) => {
          const found = /^\s*(?:let\s+|const\s+)?([A-Za-z_$][\w$]*)\s*=\s*(.+?)\s*$/.exec(part)
          return found ? [[found[1]!, found[2]!] as [string, string]] : []
        })
      : []
  return {
    items: block.kind === 'input' ? parseValues(block.setting).map(show) : [],
    sent: 0,
    entries: [],
    tree: [],
    seen: [],
    vars,
  }
}

interface Play {
  result: DsaResult | null
  starting: boolean
  playing: boolean
  busy: boolean
  /** How many steps have been shown. */
  at: number
  speed: Speed
  /** What each block holds now. A block not listed has its starting state. */
  view: Record<string, BlockState>
  /** The block working now. */
  active: string | null
  /** The blocks it has just called. */
  called: string[]
  failed: string | null
  /** The value on its way, and how long it takes. */
  flying: { wire: string; value: string; ms: number; count: number } | null
  /** What was last said on each wire, and at each code block's end. */
  labels: Record<string, string[]>
  ends: Record<string, string[]>
  /** What was just added, block by block. */
  fresh: Record<string, string[]>
  status: { text: string; bad?: boolean }
  log: string[]
  run: () => Promise<void>
  step: () => Promise<void>
  reset: (text?: string) => void
  cycleSpeed: () => void
}

const HINT = 'Connect the out dot of one block to the in dot of another.'

const clear = {
  result: null,
  starting: false,
  playing: false,
  busy: false,
  at: 0,
  view: {},
  active: null,
  called: [],
  failed: null,
  flying: null,
  labels: {},
  ends: {},
  fresh: {},
  log: [],
} satisfies Partial<Play>

/** Goes up on every reset, so that what was playing stops. */
let generation = 0
let flights = 0

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const short = (text: string) => (text.length > 34 ? `${text.slice(0, 33)}…` : text)
const named = (id: string) => nameOf(useDsaStore.getState().design, id)

/** What the running block did to those it uses: their contents, and their wires' words. */
function calls(state: Play, block: string, used: Used[]) {
  const view = { ...state.view }
  const labels = { ...state.labels }
  const fresh: Record<string, string[]> = {}
  for (const other of used) {
    view[other.block] = other.state
    fresh[other.block] = other.fresh
    const wire = wireId({ from: block, to: other.block, uses: true })
    if (other.ops.length) labels[wire] = other.ops.slice(0, 3).map(short)
    else delete labels[wire]
  }
  const called = used.filter((other) => other.ops.length).map((other) => other.block)
  return { view, labels, fresh, called }
}

export function errorText(error: DsaError) {
  const line = error.line ? `, line ${error.line}` : ''
  const block = named(error.block)
  if (error.starting) return `Check the starting values in ${block}: ${error.message}`
  const where = error.atEnd ? `${block}, at the end${line}` : `${block}${line}`
  return error.message.startsWith('SyntaxError')
    ? `Check the code in ${where}: ${error.message}`
    : `${where}: ${error.message}`
}

export const usePlayStore = create<Play>()((set, get) => {
  /** Runs the code, unless there are moves still to show. */
  async function ready(): Promise<boolean> {
    if (get().starting) return false
    const { result, at } = get()
    if (result && at >= result.steps.length) get().reset()
    else if (result) return true

    const { design } = useDsaStore.getState()
    const problem = startProblem(design)
    if (problem) {
      set({ status: { text: problem, bad: true } })
      return false
    }
    const mine = generation
    set({ starting: true, failed: null, status: { text: 'Running the code…' } })
    const answer = await runInSandbox({ kind: 'dsa', seed: 1, design })
    if (mine !== generation) return false
    set({ starting: false })

    if (answer.kind === 'dsa') {
      const { error, steps } = answer.result
      // With nothing to play, say what is wrong straight away.
      if (error && !steps.length) {
        set({ failed: error.block, status: { text: errorText(error), bad: true } })
        return false
      }
      set({ result: answer.result })
      return true
    }
    if (answer.kind === 'timeout') {
      const where = answer.component ? ` in ${named(answer.component)}` : ''
      set({
        failed: answer.component ?? null,
        status: { text: `Timed out${where}. Is there a loop that never ends?`, bad: true },
      })
    } else {
      const why = answer.kind === 'crashed' ? answer.message : 'the sandbox sent the wrong results.'
      set({ status: { text: `The run stopped: ${why}`, bad: true } })
    }
    return false
  }

  async function move() {
    const mine = generation
    const { result, at, speed } = get()
    const step = result!.steps[at]!

    // What it asked of other blocks is said first, then what it did itself.
    const did = [...step.used.flatMap((other) => other.ops), ...step.ops].join('; ')

    if (step.kind === 'end') {
      const said = `${named(step.block)}, at the end: ${did}`
      set((state) => {
        const used = calls(state, step.block, step.used)
        return {
          ...used,
          view: { ...used.view, [step.block]: step.state },
          active: step.block,
          ends: { ...state.ends, [step.block]: step.ops.slice(0, 3).map(short) },
          at: at + 1,
          status: { text: said },
          log: [...state.log, said],
        }
      })
      return
    }

    const wire = wireId(step)
    const ms = still() ? 60 : 900 / speed
    set((state) => {
      const labels = { ...state.labels }
      delete labels[wire]
      return {
        view: { ...state.view, [step.from]: step.source },
        active: step.from,
        called: [],
        fresh: {},
        labels,
        flying: { wire, value: step.value, ms, count: ++flights },
        status: { text: `${step.value} leaves ${named(step.from)} for ${named(step.to)}` },
      }
    })
    await wait(ms)
    if (mine !== generation) return

    set((state) => {
      const used = calls(state, step.to, step.used)
      return {
        view: { ...used.view, [step.to]: step.target },
        active: step.to,
        called: used.called,
        fresh: { ...used.fresh, [step.to]: step.fresh },
        labels: { ...used.labels, [wire]: step.ops.slice(0, 3).map(short) },
        flying: null,
        at: at + 1,
        status: { text: `${named(step.to)}: ${did}` },
        log: [...state.log, `${named(step.from)} → ${named(step.to)}: ${step.value} · ${did}`],
      }
    })
  }

  /** Says how it ended, once the last move has been shown. */
  function finish() {
    const { result, at } = get()
    if (!result || at < result.steps.length) return
    const { error, stopped } = result
    set({
      playing: false,
      active: null,
      called: [],
      fresh: {},
      failed: error?.block ?? null,
      status: error
        ? { text: errorText(error), bad: true }
        : stopped
          ? { text: `Stopped after ${at} moves. Is there a loop that never ends?`, bad: true }
          : { text: `Done in ${at} ${at === 1 ? 'move' : 'moves'}.` },
    })
  }

  return {
    ...clear,
    speed: 1,
    status: { text: HINT },

    run: async () => {
      if (get().playing) return set({ playing: false })
      // Still finishing the move it was paused on, so just carry on.
      if (get().busy) return set({ playing: true })
      if (!(await ready())) return
      const mine = generation
      set({ playing: true, busy: true })
      while (mine === generation && get().playing && get().at < get().result!.steps.length) {
        await move()
        await wait(450 / get().speed)
      }
      if (mine !== generation) return
      set({ busy: false })
      finish()
    },

    step: async () => {
      if (get().busy) return
      set({ playing: false })
      if (!(await ready())) return
      const mine = generation
      set({ busy: true })
      if (get().at < get().result!.steps.length) await move()
      if (mine !== generation) return
      set({ busy: false })
      finish()
    },

    reset: (text = HINT) => {
      generation++
      set({ ...clear, status: { text } })
    },

    cycleSpeed: () => set(({ speed }) => ({ speed: speed === 1 ? 2 : speed === 2 ? 0.5 : 1 })),
  }
})

/** Everything a run depends on. Moving a box doesn't change it. */
const signature = () => {
  const { blocks, wires } = useDsaStore.getState().design
  return JSON.stringify([
    blocks.map(({ id, code, atEnd, setting }) => [id, code, atEnd, setting]),
    wires,
  ])
}

let ran = signature()
useDsaStore.subscribe(() => {
  const now = signature()
  if (now === ran) return
  ran = now
  const { result, starting, reset } = usePlayStore.getState()
  reset(result || starting ? 'The canvas changed. Run it again.' : undefined)
})
