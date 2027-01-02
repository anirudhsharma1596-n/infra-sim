// Moves values from block to block and records each move, to be played back.
// The sandbox runs this; it evaluates the code and hands it in through `load`.
// The same canvas can also be called as a component: values in, values out. It
// can count the steps it takes as it goes (see cost.ts).
import { describeError, SimError } from '../../engine/logic/errors.ts'
import { blockTypes, hasCode, isData } from './blocks.ts'
import { CodeProblem, helpers, sourceOf, type BlockSource, type Part } from './source.ts'
import type { Block, BlockState, DsaDesign, DsaError, DsaResult, Step, Used } from './types.ts'
import { parseEdges, parseValues, show } from './values.ts'

export const MAX_STEPS = 300
/** As many items, keys or seen nodes of one block as are shown. */
const MOST_SHOWN = 100
/** Values in a tree that is drawn, and in one that isn't: as many as a call takes. */
const MOST_NODES = { drawn: 500, unseen: 1000 }
/** As many things as one move says. */
const MOST_NOTES = 8

interface Compiled {
  each: (i: unknown) => unknown
  end: () => unknown
  read: () => [string, unknown][]
}

export interface DsaHost {
  /** Evaluates a block's source, so this is only ever done in the sandbox. */
  load: (id: string, source: string) => (api: Record<string, unknown>) => Compiled
  lineOf: (error: unknown, id: string) => number | null
  /** Told before a block's code runs, to name it if it never comes back. */
  onEnter?: (block: string) => void
}

/** Code that has taken more steps than are being counted. */
class TooMuch extends Error {}

interface Node {
  value: unknown
  left: number | null
  right: number | null
}

/** A block while it runs. */
interface Live {
  block: Block
  items: unknown[]
  sent: number
  map: Map<unknown, unknown>
  tree: Node[]
  seen: Set<unknown>
  compiled?: Compiled
  source?: BlockSource
  /** What code is given to call this block, once something has asked. */
  handle?: unknown
}

/** What was done to one block while some code ran. */
interface Done {
  ops: string[]
  fresh: string[]
}

interface Flying {
  from: string
  to: string
  value: unknown
}

export interface DsaOptions {
  /** Keep each move, to be played back. */
  record?: boolean
  /** As many moves as a run may take before it is stopped. */
  maxMoves?: number
  /** Count the steps taken, and stop at this many. Left out, none are counted. */
  count?: number
}

export type DsaRun = DsaResult & {
  /** What reached the first Output, as it is. */
  output: unknown[]
  /** Steps taken, where they were counted. */
  work: number
  /** The most values held at once in blocks and variables, where counted. */
  space: number
}

/** Looking through more than this at once is put off for longer. */
const LOOKED = 1000

/**
 * The values kept in these lists, maps, sets and objects, and in any inside
 * them. A number or a word is one.
 */
function slots(roots: unknown[], limit: number) {
  const met = new Set<unknown>()
  let total = 0
  const next: { value: unknown; inside: boolean }[] = roots.map((value) => ({
    value,
    inside: false,
  }))
  while (next.length && total < limit) {
    const { value, inside } = next.pop()!
    if (value === undefined || typeof value === 'function') {
      // Nothing is kept by a name that was never given a value.
      if (inside) total++
    } else if (value === null || typeof value !== 'object') {
      total++
    } else if (met.has(value)) {
      // Kept once. Another name for it is nothing more, but a place in a list is.
      if (inside) total++
    } else {
      met.add(value)
      const held: unknown[] =
        value instanceof Map
          ? [...Map.prototype.values.call(value)]
          : value instanceof Set
            ? [...Set.prototype.values.call(value)]
            : Array.isArray(value)
              ? value
              : Object.values(value)
      if (!held.length && inside) total++
      for (const item of held) next.push({ value: item, inside: true })
    }
  }
  return total
}

export const runDsa = (design: DsaDesign, host: DsaHost): DsaRun => createDsa(design, host)()

/**
 * A canvas ready to run. Each call sends `values` in at the first Input, or what
 * Input holds when none are given. What the other blocks hold is kept between
 * calls, as are their variables.
 */
export function createDsa(
  design: DsaDesign,
  host: DsaHost,
  { record = true, maxMoves = MAX_STEPS, count = 0 }: DsaOptions = {},
) {
  let steps: Step[] = []
  let moves = 0
  let work = 0
  /** Whether it has been called before: what starting code did counts once. */
  let ran = false
  const over = () => count > 0 && work >= count
  let space = 0
  /** Moves before everything is looked through again. */
  let lookAt = 0
  /** Counts what code does, and stops code that does too much to count. */
  function spend(amount = 1) {
    if (!count) return
    work += amount
    if (over()) throw new TooMuch()
  }
  /** The block whose turn it is, what it did, and what it did to those it uses. */
  let running: Live | null = null
  let own: Done = { ops: [], fresh: [] }
  let others = new Map<Live, Done>()

  function turnOf(live: Live) {
    running = live
    own = { ops: [], fresh: [] }
    others = new Map()
  }

  function doneTo(live: Live): Done {
    if (live === running) return own
    let done = others.get(live)
    if (!done) others.set(live, (done = { ops: [], fresh: [] }))
    return done
  }

  /** Only a move that is played back has anything to say. */
  const note = (live: Live, text: string) => {
    if (!record) return
    const { ops } = doneTo(live)
    if (ops.length < MOST_NOTES) ops.push(text)
  }

  const lives = new Map<string, Live>(
    design.blocks.map((block) => [
      block.id,
      {
        block,
        items: block.kind === 'input' ? parseValues(block.setting) : [],
        sent: 0,
        map: new Map(),
        tree: [],
        seen: new Set(),
      },
    ]),
  )
  const order = [...lives.values()]
  /** Arrays that take from the front at once: a queue and a linked list. */
  const quick = new WeakSet(
    order
      .filter(({ block }) => block.kind === 'queue' || block.kind === 'list')
      .map((live) => live.items),
  )
  const holding = order.filter(({ block }) => isData(block.kind))
  /** What the blocks hold, going by how many they say they do. */
  function inBlocks() {
    let total = 0
    for (const { items, map, tree, seen } of holding) {
      total += items.length + map.size + tree.length + seen.size
    }
    return total
  }
  /** The values in variables, as last looked through. */
  let inVariables = 0
  /** Called when a block has been given something, to keep the most there was. */
  function peak() {
    if (count) space = Math.max(space, inBlocks() + inVariables)
  }

  /** Looks through everything kept: slower, so less often when there is more. */
  function look(now = false) {
    if (!count) return
    if (now || moves >= lookAt) {
      // Blocks first, so that a variable naming one adds nothing.
      const blocks = holding.flatMap(({ items, map, tree, seen }) => [
        items,
        map,
        seen,
        tree.map((node) => node.value),
      ])
      const variables = order.flatMap(
        (live) => live.compiled?.read().map(([, value]) => value) ?? [],
      )
      const inside = slots(blocks, count)
      const all = slots([...blocks, ...variables], count)
      inVariables = all - inside
      space = Math.max(space, all)
      lookAt = moves + Math.ceil(all / LOOKED)
    }
    peak()
  }

  /** The wires that values travel along. */
  const outs = (id: string) => design.wires.filter((wire) => !wire.uses && wire.from === id)
  /** The blocks a Code block may call. */
  const usedBy = (id: string) =>
    design.wires.flatMap((wire) => {
      const target = lives.get(wire.to)!
      const allowed = wire.uses && wire.from === id && lives.get(id)!.block.kind === 'code'
      return allowed && isData(target.block.kind) ? [target] : []
    })
  const flight: Flying[] = []
  const send = (from: string, value: unknown) => {
    for (const wire of outs(from)) flight.push({ from, to: wire.to, value })
  }
  /** What a return sends on: nothing, one value, or each of a list. */
  const returned = (out: unknown) =>
    out === undefined || out === null ? [] : Array.isArray(out) ? [...(out as unknown[])] : [out]

  /** What code calls a block: its own by kind, one it uses by its id. */
  const calledAs = (live: Live) => (live === running ? live.block.kind : live.block.id)

  /** Notes what was read from a block someone else is using. Its own reads are not worth saying. */
  function read<T>(live: Live, call: string, value: T): T {
    spend()
    if (live !== running) note(live, `${calledAs(live)}.${call} → ${show(value)}`)
    return value
  }

  /** An array that says what is done to it. */
  function watched(live: Live) {
    const { items } = live
    const { kind } = live.block
    const method = (key: 'push' | 'pop' | 'shift' | 'unshift') => ({
      value: (...values: unknown[]) => {
        spend()
        note(live, `${calledAs(live)}.${key}(${values.map(show).join(', ')})`)
        const before = items.length
        const result = (Array.prototype[key] as (...args: unknown[]) => unknown).apply(
          items,
          values,
        )
        peak()
        if (key === 'push') {
          for (let at = before; at < items.length; at++) doneTo(live).fresh.push(String(at))
        }
        return result
      },
    })
    // A stack's top and a queue's front: the value that would be taken next.
    if (kind === 'stack' || kind === 'queue') {
      const end = kind === 'stack' ? 'top' : 'front'
      const next = () => items[kind === 'stack' ? items.length - 1 : 0]
      Object.defineProperties(items, {
        [end]: { get: () => read(live, end, next()) },
        peek: { value: () => read(live, 'peek()', next()) },
        isEmpty: {
          value: () => {
            spend()
            return items.length === 0
          },
        },
      })
    }
    return Object.defineProperties(items, {
      push: method('push'),
      pop: method('pop'),
      shift: method('shift'),
      unshift: method('unshift'),
    })
  }

  function watchedMap(live: Live) {
    const { map } = live
    return Object.defineProperties(map, {
      set: {
        value: (key: unknown, value: unknown) => {
          spend()
          note(live, `${calledAs(live)}.set(${show(key)}, ${show(value)})`)
          doneTo(live).fresh.push(show(key))
          Map.prototype.set.call(map, key, value)
          peak()
          return map
        },
      },
      get: {
        value: (key: unknown) => read(live, `get(${show(key)})`, Map.prototype.get.call(map, key)),
      },
      has: {
        value: (key: unknown) => read(live, `has(${show(key)})`, Map.prototype.has.call(map, key)),
      },
      delete: {
        value: (key: unknown) => {
          spend()
          note(live, `${calledAs(live)}.delete(${show(key)})`)
          return Map.prototype.delete.call(map, key)
        },
      },
    })
  }

  function insert(live: Live, value: unknown) {
    const { tree, block } = live
    const most = record ? MOST_NODES.drawn : MOST_NODES.unseen
    if (tree.length >= most) {
      throw new SimError(`A tree here holds at most ${most} values.`)
    }
    const id = tree.length
    tree.push({ value, left: null, right: null })
    peak()
    const path: string[] = []
    if (id > 0 && block.kind === 'bst') {
      let parent = tree[0]!
      for (;;) {
        const side = (value as number) < (parent.value as number) ? 'left' : 'right'
        path.push(`${side} of ${show(parent.value)}`)
        const next = parent[side]
        if (next === null) {
          parent[side] = id
          break
        }
        parent = tree[next]!
      }
    } else if (id > 0) {
      tree[Math.floor((id - 1) / 2)]![id % 2 === 1 ? 'left' : 'right'] = id
    }
    // One for putting it there, and one for each node passed on the way down.
    spend(1 + path.length)
    doneTo(live).fresh.push(String(id))
    const where = path.length ? `: ${path.join(', ')}` : ''
    note(live, `${calledAs(live)}.insert(${show(value)})${where}`)
  }

  function graphOf(live: Live) {
    const next = parseEdges(live.block.setting)
    const seen = Object.defineProperty(live.seen, 'add', {
      value: (node: unknown) => {
        spend()
        if (!live.seen.has(node)) doneTo(live).fresh.push(show(node))
        Set.prototype.add.call(live.seen, node)
        peak()
        return live.seen
      },
    })
    const neighbors = (node: unknown) => {
      const found = [...(next.get(node as string) ?? [])]
      spend(found.length)
      return read(live, `neighbors(${show(node)})`, found)
    }
    return { neighbors, seen }
  }

  /** What code is given to call a data block, made once and shared. */
  function handle(live: Live) {
    const { kind } = live.block
    live.handle ??=
      kind === 'map'
        ? watchedMap(live)
        : kind === 'bst' || kind === 'tree'
          ? { insert: (value: unknown) => insert(live, value) }
          : kind === 'graph'
            ? graphOf(live)
            : watched(live)
    return live.handle
  }

  function apiFor(live: Live): Record<string, unknown> {
    const { id, kind } = live.block
    const api: Record<string, unknown> = {
      __step: () => spend(),
      __walk: (value: unknown) => {
        const { length, size } = (value ?? {}) as { length?: unknown; size?: unknown }
        const items = typeof length === 'number' ? length : size
        if (typeof items === 'number') spend(items)
        return value
      },
      __sort: (value: unknown) => {
        const items = (value as { length?: number } | null)?.length ?? 0
        if (items > 1) spend(items * Math.ceil(Math.log2(items)))
        return value
      },
      __shift: (value: unknown) => {
        if (Array.isArray(value) && !quick.has(value)) spend(value.length)
        return value
      },
      __join: (pieces: (string | (() => unknown))[]) =>
        (record ? pieces : [])
          .map((piece) => {
            if (typeof piece === 'string') return piece
            try {
              return show(piece())
            } catch {
              return '?'
            }
          })
          .join(''),
      __note: (name: string, sum: string | null, get: () => unknown) => {
        if (!record) return
        const value = show(get())
        const text =
          sum === null || sum === value ? `${name} = ${value}` : `${name} = ${sum} = ${value}`
        note(live, text)
      },
    }
    if (isData(kind)) {
      for (const name of helpers[kind] ?? []) {
        api[name] = name === 'seen' ? (handle(live) as { seen: unknown }).seen : handle(live)
      }
    }
    for (const other of usedBy(id)) api[other.block.id] = handle(other)
    return api
  }

  const vars = (live: Live): [string, string][] =>
    live.compiled?.read().map(([name, value]) => [name, show(value)]) ?? []

  const shown = (list: unknown[]) => {
    const some = list.slice(0, MOST_SHOWN).map(show)
    return list.length > MOST_SHOWN ? [...some, '…'] : some
  }

  const stateOf = (live: Live): BlockState => ({
    items: shown(live.items),
    sent: live.sent,
    entries: [...live.map].slice(0, MOST_SHOWN).map(([key, value]) => [show(key), show(value)]),
    tree: live.tree.map(({ value, left, right }) => ({ value: show(value), left, right })),
    seen: shown([...live.seen]),
    vars: vars(live),
  })

  /** A block that is there but not connected is a likely reason for a name to be missing. */
  function hinted(live: Live, message: string) {
    const name = /^ReferenceError: (\w+) is not defined$/.exec(message)?.[1]
    const other = name ? lives.get(name)?.block : undefined
    if (live.block.kind !== 'code' || !other || !isData(other.kind)) return message
    return `${message}. Connect this code to the ${blockTypes[other.kind].label} with a "uses" wire.`
  }

  /** An error as the canvas reports it, with the line in the learner's text. */
  function failure(live: Live, part: Part, thrown: unknown): DsaError {
    const { id } = live.block
    let line: number | null = null
    if (thrown instanceof CodeProblem) line = thrown.line
    else if (live.source) {
      const at = host.lineOf(thrown, id)
      const { first, count } = live.source.lines[part]
      if (at !== null && at >= first && at < first + count) line = at - first + 1
    }
    return {
      block: id,
      message: hinted(live, describeError(thrown)),
      line,
      atEnd: part === 'end',
      ...(part === 'start' && { starting: true }),
    }
  }

  const stopped = (error: DsaError | null, tooLong = false): DsaRun => ({
    steps,
    error,
    stopped: tooLong,
    output: [...(outputs[0]?.items ?? [])],
    work: Math.min(work, count),
    space,
  })

  /** Why the canvas can't be run at all. */
  let broken: DsaError | null = null
  for (const live of order) {
    if (!hasCode(live.block.kind)) continue
    try {
      live.source = sourceOf(
        live.block,
        usedBy(live.block.id).map((other) => other.block.id),
        count > 0,
      )
      host.onEnter?.(live.block.id)
      live.compiled = host.load(live.block.id, live.source.source)(apiFor(live))
    } catch (error) {
      const part = error instanceof CodeProblem ? error.part : 'start'
      broken = failure(live, part, error)
      break
    }
  }

  /** Whether values can get from one block to another. */
  function reaches(from: string, to: string) {
    const visited = new Set<string>()
    const next = [from]
    while (next.length) {
      for (const wire of outs(next.pop()!)) {
        if (wire.to === to) return true
        if (!visited.has(wire.to)) {
          visited.add(wire.to)
          next.push(wire.to)
        }
      }
    }
    return false
  }

  const inputs = order.filter((live) => live.block.kind === 'input')
  const outputs = order.filter((live) => live.block.kind === 'output')
  const finished = new Set<string>()
  /** The trees and "At the end"s still to go, upstream ones first. */
  function nextToFinish() {
    const waiting = order.filter(({ block, tree }) => {
      if (finished.has(block.id)) return false
      if (!inputs.some((input) => reaches(input.block.id, block.id))) return false
      if (block.kind === 'bst' || block.kind === 'tree') {
        return tree.length > 0 && outs(block.id).length > 0
      }
      return block.kind === 'code' && block.atEnd.trim() !== ''
    })
    const first = waiting.find(({ block }) =>
      waiting.every(
        (other) =>
          other.block.id === block.id ||
          !reaches(other.block.id, block.id) ||
          reaches(block.id, other.block.id),
      ),
    )
    return first ?? waiting[0]
  }

  function inOrder(tree: Node[], at: number | null, out: unknown[] = []) {
    if (at === null) return out
    const node = tree[at]!
    inOrder(tree, node.left, out)
    out.push(node.value)
    inOrder(tree, node.right, out)
    return out
  }

  /** The blocks the running one uses, as they are now. */
  const usedNow = (live: Live): Used[] =>
    usedBy(live.block.id).map((other) => {
      const { ops, fresh } = others.get(other) ?? { ops: [], fresh: [] }
      return { block: other.block.id, ops, fresh, state: stateOf(other) }
    })

  /** Records what changed in a block that its code didn't already say. */
  function noteChanges(live: Live, before: [string, string][]) {
    if (!record) return
    for (const [name, value] of vars(live)) {
      const old = before.find(([other]) => other === name)?.[1]
      if (value !== old && !own.ops.some((op) => op.startsWith(`${name} = `))) {
        note(live, `${name} = ${value} (was ${old})`)
      }
    }
  }

  /** Counts a move, and keeps it if moves are being played back. */
  function moved(step: () => Step) {
    moves++
    if (count) work++
    look()
    if (record) steps.push(step())
  }

  function run(values?: unknown[]): DsaRun {
    // A new call starts with nothing on its way in or out.
    steps = []
    moves = 0
    flight.length = 0
    finished.clear()
    if (ran) work = 0
    ran = true
    space = 0
    lookAt = 0
    for (const output of outputs) output.items.length = 0
    inputs.forEach((input, at) => {
      input.sent = 0
      const given = at === 0 ? values : undefined
      input.items = given ? [...given] : parseValues(input.block.setting)
    })
    if (over()) return stopped(null, true)
    return broken ? stopped(broken) : travel()
  }

  function travel(): DsaRun {
    for (;;) {
      if (moves >= maxMoves || over()) return stopped(null, true)

      if (!flight.length) {
        // Nothing is travelling, so the next value sets off.
        const input = inputs.find(
          (live) => live.sent < live.items.length && outs(live.block.id).length,
        )
        if (input) {
          send(input.block.id, input.items[input.sent++])
          continue
        }
        const holder = order.find(
          ({ block, items, sent }) =>
            outs(block.id).length > 0 &&
            (block.kind === 'array'
              ? sent < items.length
              : (block.kind === 'queue' || block.kind === 'stack') && items.length > 0),
        )
        if (holder) {
          const { items, block } = holder
          const value =
            block.kind === 'array'
              ? items[holder.sent++]
              : block.kind === 'queue'
                ? Array.prototype.shift.call(items)
                : Array.prototype.pop.call(items)
          send(block.id, value)
          continue
        }

        const last = nextToFinish()
        if (!last) {
          look(true)
          return stopped(null)
        }
        const { id, kind } = last.block
        finished.add(id)
        if (kind !== 'code') {
          for (const value of inOrder(last.tree, 0)) send(id, value)
          continue
        }
        turnOf(last)
        const before = record ? vars(last) : []
        let out: unknown[]
        try {
          host.onEnter?.(id)
          out = returned(last.compiled!.end())
        } catch (error) {
          return over() ? stopped(null, true) : stopped(failure(last, 'end', error))
        }
        for (const value of out) send(id, value)
        noteChanges(last, before)
        if (out.length) note(last, `returns ${out.map(show).join(', ')}`)
        else if (!own.ops.length) note(last, 'returns nothing')
        const { ops } = own
        moved(() => ({
          kind: 'end',
          block: id,
          ops,
          state: stateOf(last),
          used: usedNow(last),
        }))
        continue
      }

      const { from, to, value } = flight.shift()!
      const target = lives.get(to)!
      turnOf(target)
      if (target.block.kind === 'output') {
        own.fresh.push(String(target.items.push(value) - 1))
        note(target, `keeps ${show(value)}`)
      } else {
        const before = record ? vars(target) : []
        let out: unknown[]
        try {
          host.onEnter?.(to)
          out = returned(target.compiled!.each(value))
        } catch (error) {
          return over() ? stopped(null, true) : stopped(failure(target, 'each', error))
        }
        for (const item of out) send(to, item)
        noteChanges(target, before)
        if (!own.ops.length) {
          if (out.length) note(target, `passes on ${out.map(show).join(', ')}`)
          else note(target, target.block.kind === 'graph' ? 'nothing new' : 'stops here')
        }
      }
      const { ops, fresh } = own
      moved(() => ({
        kind: 'move',
        from,
        to,
        value: show(value),
        ops,
        fresh,
        source: stateOf(lives.get(from)!),
        target: stateOf(target),
        used: usedNow(target),
      }))
    }
  }

  return run
}
