// Names the main bottleneck and says why, in plain words.
import type { NodeModel, Side } from './types.ts'

/** The busiest second of one component (for a database, of one side of it). */
export interface Peak {
  component: string
  side: Side
  arrivals: number
  capacity: number
  /** Share turned away at that second. */
  rejected: number
  /** Only the slow server is this busy. */
  isSlow?: boolean
}

/** A request type that is slower than its target, and where its time goes. */
export interface Slow {
  label: string
  component: string
}

const CLOSE = 0.7
/** A hair over full is rounding, not overload. */
const FULL = 1.005

const count = (value: number) => Math.round(value).toLocaleString('en-US')
const percent = (share: number) => `${Math.round(share * 100)}%`

function unit(model: NodeModel | undefined, side: Side): string {
  // Only a database counts reads and writes apart.
  if (model?.kind !== 'limit' || model.writeRps === 0) return 'requests/s'
  return side === 'write' ? 'writes/s' : 'reads/s'
}

export function findBottleneck(
  peaks: Peak[],
  slow: Slow[],
  models: Record<string, NodeModel>,
  name: (id: string) => string,
): { component: string | null; text: string } {
  const load = (peak: Peak) => peak.arrivals / peak.capacity
  const busiest = peaks.filter((peak) => peak.arrivals > 0).sort((a, b) => load(b) - load(a))[0]
  if (!busiest) return { component: null, text: 'Nothing received any traffic.' }

  const { component, side, arrivals, capacity, rejected, isSlow } = busiest
  const used = load(busiest)
  let text: string
  if (used >= FULL) {
    const result = rejected
      ? `${percent(rejected)} are turned away.`
      : 'Requests queue up and wait.'
    const units = unit(models[component], side)
    text = isSlow
      ? `The slow server in ${name(component)} is overloaded: ${count(arrivals)} ${units} sent to it, ${count(capacity)} possible. ${result}`
      : `${name(component)} is overloaded: ${count(arrivals)} ${units} asked, ${count(capacity)} possible. ${result}`
  } else if (used >= CLOSE) {
    text = `${name(component)} is close to its limit: ${percent(used)} busy at the busiest second.`
  } else {
    text = `No bottleneck. The busiest component is ${name(component)}, at ${percent(used)}.`
  }

  // Slow without being overloaded: say where the time goes.
  if (used < FULL) {
    for (const { label, component } of slow) {
      text += ` ${label} is over its p99 target, mostly because of ${name(component)}.`
    }
  }
  return { component: used >= CLOSE ? component : null, text }
}
