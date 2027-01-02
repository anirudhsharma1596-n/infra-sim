// What is on the DSA canvas, with undo, and saved in this browser.
import { create } from 'zustand'
import { readDsa, saveDsa } from '../../store/persistence.ts'
import { addBlock, connect, emptyDesign, removeItems, wireProblem } from '../engine/design.ts'
import { designSchema } from '../engine/schema.ts'
import type { Block, BlockKind, DsaDesign, TestCase } from '../engine/types.ts'

const ID = 'canvas'
const UNDO_LIMIT = 50

interface Past {
  design: DsaDesign
  /** The whole canvas was replaced, so undo brings back its code too. */
  whole: boolean
}

interface State {
  design: DsaDesign
  ready: boolean
  saveState: 'saved' | 'saving' | 'off'
  selectedBlocks: string[]
  selectedWires: string[]
  past: Past[]
  future: Past[]
  /** Goes up when the canvas changed from outside the editors, so they reopen. */
  revision: number
  notice: string | null
  /** Which side of the right panel is open. */
  panel: 'block' | 'tests' | 'cost' | 'component'
  /** The design as it was when a drag began, so a drag is one undo step. */
  beforeMove: DsaDesign | null
  restore: () => Promise<void>
  add: (kind: BlockKind, at: { x: number; y: number }) => void
  connect: (from: string, to: string, uses?: boolean) => void
  move: (moves: { id: string; x: number; y: number }[], dragging: boolean) => void
  edit: (id: string, change: Partial<Pick<Block, 'code' | 'atEnd' | 'setting'>>) => void
  remove: (blocks: string[], wires: string[]) => void
  /** Puts a whole canvas in place, such as an example. */
  replace: (design: DsaDesign) => void
  undo: () => void
  redo: () => void
  select: (what: 'block' | 'wire', id: string, on: boolean) => void
  notify: (notice: string | null) => void
  /** Typing a test case, like typing code, adds no undo step. */
  setTests: (tests: TestCase[]) => void
  /** What the canvas is to be saved as. No undo step either. */
  setName: (name: string) => void
  show: (panel: State['panel']) => void
}

const remember = (past: Past[], design: DsaDesign, whole = false) =>
  [...past, { design, whole }].slice(-UNDO_LIMIT)

/** Steps back or forward, keeping what has been typed since into blocks that stay. */
function restored(to: Past, now: DsaDesign): DsaDesign {
  if (to.whole) return to.design
  return {
    ...to.design,
    ...(now.tests && { tests: now.tests }),
    ...(now.name !== undefined && { name: now.name }),
    blocks: to.design.blocks.map((block) => {
      const current = now.blocks.find((other) => other.id === block.id)
      if (!current) return block
      const { code, atEnd, setting } = current
      return { ...block, code, atEnd, setting }
    }),
  }
}

let restoring: Promise<void> | null = null

export const useDsaStore = create<State>()((set, get) => {
  const change = (design: DsaDesign, whole = false) =>
    set((state) => ({
      design,
      past: remember(state.past, state.design, whole),
      future: [],
      notice: null,
      ...(whole && { revision: state.revision + 1, selectedBlocks: [], selectedWires: [] }),
    }))

  return {
    design: emptyDesign(),
    ready: false,
    saveState: 'saved',
    selectedBlocks: [],
    selectedWires: [],
    past: [],
    future: [],
    revision: 0,
    notice: null,
    panel: 'block',
    beforeMove: null,

    restore: () => {
      restoring ??= (async () => {
        try {
          const saved = await readDsa(ID)
          const result = designSchema.safeParse(saved)
          if (result.success) set({ design: result.data })
          else if (saved !== undefined) {
            // Keep what we couldn't read: the next save would otherwise replace it.
            await saveDsa(`${ID}:unreadable`, saved)
            set({ notice: "Your saved canvas couldn't be read, so this is a new one." })
          }
        } catch {
          set({ saveState: 'off' })
        }
        set({ ready: true })
      })()
      return restoring
    },

    add: (kind, at) => {
      const { design, id } = addBlock(get().design, kind, at)
      change(design)
      set({ selectedBlocks: [id], selectedWires: [], panel: 'block' })
    },

    connect: (from, to, uses = false) => {
      const { design } = get()
      const problem = wireProblem(design, from, to, uses)
      if (problem) set({ notice: problem })
      else change(connect(design, from, to, uses))
    },

    move: (moves, dragging) =>
      set((state) => {
        const design = {
          ...state.design,
          blocks: state.design.blocks.map((block) => {
            const to = moves.find((move) => move.id === block.id)
            return to ? { ...block, x: Math.round(to.x), y: Math.round(to.y) } : block
          }),
        }
        const before = state.beforeMove ?? state.design
        if (dragging) return { design, beforeMove: before }
        const moved = design.blocks.some((block, at) => {
          const old = before.blocks[at]
          return old?.x !== block.x || old.y !== block.y
        })
        return {
          design: moved ? design : state.design,
          beforeMove: null,
          ...(moved && { past: remember(state.past, before), future: [] }),
        }
      }),

    // Typing has the editor's own undo, so it adds no step here.
    edit: (id, edited) =>
      set((state) => ({
        design: {
          ...state.design,
          blocks: state.design.blocks.map((block) =>
            block.id === id ? { ...block, ...edited } : block,
          ),
        },
      })),

    remove: (blocks, wires) => {
      if (!blocks.length && !wires.length) return
      change(removeItems(get().design, blocks, wires))
      // What is left stays selected: the panel may be where this came from.
      set((state) => ({
        selectedBlocks: state.selectedBlocks.filter((id) => !blocks.includes(id)),
        selectedWires: state.selectedWires.filter((id) => !wires.includes(id)),
      }))
    },

    replace: (design) => change(design, true),

    undo: () =>
      set((state) => {
        const last = state.past.at(-1)
        if (!last) return state
        return {
          design: restored(last, state.design),
          past: state.past.slice(0, -1),
          future: [...state.future, { design: state.design, whole: last.whole }],
          revision: state.revision + 1,
          selectedBlocks: [],
          selectedWires: [],
        }
      }),

    redo: () =>
      set((state) => {
        const next = state.future.at(-1)
        if (!next) return state
        return {
          design: restored(next, state.design),
          past: remember(state.past, state.design, next.whole),
          future: state.future.slice(0, -1),
          revision: state.revision + 1,
          selectedBlocks: [],
          selectedWires: [],
        }
      }),

    select: (what, id, on) =>
      set((state) => {
        const list = what === 'block' ? state.selectedBlocks : state.selectedWires
        if (list.includes(id) === on) return state
        const next = on ? [...list, id] : list.filter((other) => other !== id)
        // Picking something on the canvas is asking to see it.
        const panel = on ? 'block' : state.panel
        return what === 'block' ? { selectedBlocks: next, panel } : { selectedWires: next, panel }
      }),

    notify: (notice) => set({ notice }),
    setTests: (tests) => set((state) => ({ design: { ...state.design, tests } })),
    setName: (name) => set((state) => ({ design: { ...state.design, name } })),
    show: (panel) => set({ panel }),
  }
})

// Saves every change, but not each frame of a drag.
let latest = useDsaStore.getState().design
useDsaStore.subscribe(({ design, ready, beforeMove, saveState }) => {
  if (!ready || saveState === 'off' || beforeMove || design === latest) return
  latest = design
  useDsaStore.setState({ saveState: 'saving' })
  saveDsa(ID, design).then(
    () => {
      if (latest === design) useDsaStore.setState({ saveState: 'saved' })
    },
    () => useDsaStore.setState({ saveState: 'off' }),
  )
})
