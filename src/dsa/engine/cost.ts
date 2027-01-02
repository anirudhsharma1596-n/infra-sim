// How many steps a canvas takes on 10, 100 or 1,000 values, and how many values
// it holds at once, and how both grow. The first is its time and the second its
// space.
// A step is a value moving along a wire, something done to a block, a turn of a
// loop, a call of a function written here, or an item walked past by a built-in.
// Counting is the same every time, unlike timing.
import { createRng } from '../../engine/rng.ts'
import { testEnds } from './check.ts'
import { nameOf } from './design.ts'
import { createDsa, type DsaHost } from './run.ts'
import type { DsaDesign } from './types.ts'
import { parseValues } from './values.ts'

/** Counting stops here: anything that takes this many is far too slow already. */
export const MAX_WORK = 2_000_000
/** The sizes on the chart. A call to a component takes up to 1,000 values. */
export const SIZES = [10, 100, 250, 500, 750, 1000]
const MAX_MOVES = 100_000

export interface CostPoint {
  items: number
  steps: number
  /** The most values held at once, not counting Input and Output. */
  space: number
  /** It takes more than could be counted. */
  over?: boolean
}

export interface Costs {
  /** One for each size, unless something went wrong. */
  points: CostPoint[]
  /** Why it couldn't be measured. */
  problem: string | null
}

/**
 * Values to measure with, the same every time. Numbers up to twice as many as
 * there are, so that some come round again; or, where Input holds words, those.
 */
export function sampleValues(design: DsaDesign, items: number, seed: number): unknown[] {
  const own = parseValues(testEnds(design).input?.setting ?? '')
  const words = own.some((value) => typeof value === 'string') ? own : null
  const random = createRng(seed)
  return Array.from({ length: items }, () =>
    words ? words[Math.floor(random() * words.length)] : 1 + Math.floor(random() * items * 2),
  )
}

/** One run with this many values. */
export function costOf(
  design: DsaDesign,
  host: DsaHost,
  items: number,
  seed: number,
): CostPoint & { problem: string | null } {
  const { input, output } = testEnds(design)
  if (!input || !output) {
    const problem = 'It needs an Input and an Output to be measured.'
    return { items, steps: 0, space: 0, problem }
  }
  const run = createDsa(design, host, { record: false, maxMoves: MAX_MOVES, count: MAX_WORK })
  const { error, stopped, work, space } = run(sampleValues(design, items, seed))

  let problem: string | null = null
  if (error) {
    const line = error.line === null ? '' : `, line ${error.line}`
    problem = `${nameOf(design, error.block)}${line}: ${error.message}`
  }
  const steps = stopped ? MAX_WORK : work
  return { items, steps, space, ...(stopped && { over: true }), problem }
}

export function costs(
  design: DsaDesign,
  host: DsaHost,
  sizes = SIZES,
  seed = 1,
  /** Told before each size, so that a long measurement isn't taken for stuck code. */
  onSize?: () => void,
): Costs {
  const points: CostPoint[] = []
  let over = false
  for (const items of sizes) {
    // A bigger size would only take longer to say the same.
    if (over) {
      points.push({ items, steps: MAX_WORK, space: 0, over })
      continue
    }
    onSize?.()
    const { problem, ...point } = costOf(design, host, items, seed)
    if (problem) return { points: [], problem }
    over = !!point.over
    points.push(point)
  }
  return { points, problem: null }
}

const number = (value: number) => Math.round(value).toLocaleString('en-US')

/** The size to compare the biggest with: a tenth of it, or the smallest. */
const tenthOf = (points: CostPoint[], last: CostPoint) =>
  points.findLast((point) => point.items * 10 <= last.items) ?? points[0]!

/** What the points say about the space taken, in a sentence. */
export function spaceGrowth(points: CostPoint[]): string {
  const counted = points.filter((point) => !point.over)
  const last = counted.at(-1)
  if (!last) return ''
  const small = tenthOf(counted, last)
  const more = last.space / Math.max(1, small.space)
  if (more <= 1.5) {
    const most = Math.max(...counted.map((point) => point.space))
    if (!most) return 'It keeps nothing of its own, like O(1).'
    const held = `${number(most)} ${most === 1 ? 'value' : 'values'}`
    return `It holds at most ${held}, however many items there are, like O(1).`
  }
  const times = more / (last.items / small.items)
  if (times <= 0.5) return 'It grows more slowly than the items.'
  if (times <= 1.3) return 'It grows in step with the items, like O(n).'
  if (times <= 3) return 'It grows a little faster than the items, like O(n log n).'
  return 'It grows with the square of the items or faster, like O(n²).'
}

/** What the points say about how the steps grow, in a sentence. */
export function growth(points: CostPoint[]): string {
  const last = points.at(-1)
  if (!last) return ''
  const big = points.find((point) => point.over)
  if (big) {
    return `With ${number(big.items)} items it takes more than ${number(MAX_WORK)} steps, too many to count. It grows far faster than the items.`
  }
  // Ten times the items: how many times the steps?
  const small = tenthOf(points, last)
  const times = last.steps / Math.max(1, small.steps) / (last.items / small.items)
  const each = number(last.steps / last.items)
  if (times <= 1.3) {
    const unit = each === '1' ? 'step' : 'steps'
    return `It grows in step with the items, like O(n): about ${each} ${unit} for each, however many there are.`
  }
  if (times <= 3) {
    return 'It grows a little faster than the items, like O(n log n).'
  }
  if (times <= 15) {
    return 'It grows with the square of the items, like O(n²): twice the items take about four times the steps.'
  }
  return 'It grows even faster than the square of the items.'
}
