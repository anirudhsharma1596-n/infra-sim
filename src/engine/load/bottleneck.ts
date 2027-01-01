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
  /** Only one shard is this busy. */
  isHot?: boolean
}

/** A database that had no connections left for some app servers. */
export interface Refusal {
  component: string
  wanted: number
  allowed: number
}

/** A queue that couldn't keep up. */
export interface Backlog {
  component: string
  /** The most messages a second put on it. */
  arrivals: number
  /** The most a second its consumer could handle, at the worst moment. */
  capacity: number
  oldestS: number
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
  const apart = model?.kind === 'cluster' || (model?.kind === 'limit' && model.writeRps > 0)
  if (!apart) return 'requests/s'
  return side === 'write' ? 'writes/s' : 'reads/s'
}

export function findBottleneck(
  peaks: Peak[],
  slow: Slow[],
  models: Record<string, NodeModel>,
  name: (id: string) => string,
  refusal?: Refusal,
  backlog?: Backlog,
): { component: string | null; text: string } {
  const found = findOverload(peaks, slow, models, name, refusal)
  if (!backlog) return found

  const queue = `Messages pile up in ${name(backlog.component)}: up to ${count(backlog.arrivals)} arrive a second and at worst ${count(backlog.capacity)} can be handled, so one waited ${count(backlog.oldestS)} s. Let it handle more at once, or make each message quicker.`
  // Something users wait for matters more than work done afterwards.
  return found.component === null
    ? { component: backlog.component, text: queue }
    : { component: found.component, text: `${found.text} ${queue}` }
}

function findOverload(
  peaks: Peak[],
  slow: Slow[],
  models: Record<string, NodeModel>,
  name: (id: string) => string,
  refusal?: Refusal,
): { component: string | null; text: string } {
  const load = (peak: Peak) => peak.arrivals / peak.capacity
  const busiest = peaks.filter((peak) => peak.arrivals > 0).sort((a, b) => load(b) - load(a))[0]
  if (!busiest) return { component: null, text: 'Nothing received any traffic.' }

  const { component, side, arrivals, capacity, rejected, isSlow, isHot } = busiest
  const used = load(busiest)
  const model = models[component]
  if (model?.kind === 'function' && used >= FULL) {
    const seconds = model.concurrency / capacity
    return {
      component,
      text: `${name(component)} is out of room: ${count(model.concurrency)} can run at once, and each run takes about ${seconds.toFixed(1)} s, so ${count(capacity)} requests/s is the most. ${count(arrivals)} asked, and ${percent(rejected)} are turned away.`,
    }
  }
  if (used < FULL && refusal) {
    return {
      component: refusal.component,
      text: `${name(refusal.component)} runs out of connections: app servers want ${count(refusal.wanted)}, it allows ${count(refusal.allowed)}. The rest are refused.`,
    }
  }
  let text: string
  if (used >= FULL) {
    const result = rejected
      ? `${percent(rejected)} are turned away.`
      : 'Requests queue up and wait.'
    const units = unit(models[component], side)
    const asked = `${count(arrivals)} ${units}`
    const possible = `${count(capacity)} possible. ${result}`
    if (isSlow) {
      text = `The slow server in ${name(component)} is overloaded: ${asked} sent to it, ${possible}`
    } else if (isHot) {
      text = `One shard of ${name(component)} is overloaded: ${asked} sent to it, ${possible} More shards won’t help if one key gets most of them.`
    } else {
      text = `${name(component)} is overloaded: ${asked} asked, ${possible}`
    }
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
