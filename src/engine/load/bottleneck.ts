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

/** A queue, or a reader of a stream, that couldn't keep up. */
export interface Backlog {
  component: string
  /** For a stream: the box reading it, and whether every event has the same key. */
  stream?: { reader: string; sameKey: boolean }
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
  const found = findLimit(peaks, slow, models, name, refusal)
  if (!backlog) return found

  const { stream } = backlog
  const rates = `up to ${count(backlog.arrivals)} arrive a second and at worst ${count(backlog.capacity)} can be handled`
  const waited = `so one waited ${count(backlog.oldestS)} s`
  const more = !stream
    ? 'Let it handle more at once, or make each message quicker.'
    : stream.sameKey
      ? 'Events with the same key share a partition, so more partitions won’t help: choose a key that differs, or make each event quicker.'
      : 'Add partitions, or make each event quicker.'
  const what = stream
    ? `${name(stream.reader)} falls behind on ${name(backlog.component)}`
    : `Messages pile up in ${name(backlog.component)}`
  const queue = `${what}: ${rates}, ${waited}. ${more}`
  // Something users wait for matters more than work done afterwards.
  return found.component === null
    ? { component: backlog.component, text: queue }
    : { component: found.component, text: `${found.text} ${queue}` }
}

/** A limiter is full on purpose, so it is told apart from what is overloaded. */
function findLimit(
  peaks: Peak[],
  slow: Slow[],
  models: Record<string, NodeModel>,
  name: (id: string) => string,
  refusal?: Refusal,
): { component: string | null; text: string } {
  const limiting = (peak: Peak) => models[peak.component]?.kind === 'limiter'
  const rest = peaks.filter((peak) => !limiting(peak))
  const over = peaks
    .filter((peak) => limiting(peak) && peak.arrivals > peak.capacity)
    .sort((a, b) => b.arrivals / b.capacity - a.arrivals / a.capacity)[0]
  if (!over) return findOverload(rest, slow, models, name, refusal)

  const found = findOverload(rest, slow, models, name, refusal, 'Nothing else is overloaded: the')
  const model = models[over.component]
  const waits = model?.kind === 'limiter' && model.algorithm === 'leaky-bucket'
  const what = !waits
    ? 'The rest were turned away.'
    : over.rejected
      ? 'The rest waited in line, and what didn’t fit was turned away.'
      : 'The rest waited in line.'
  const text = `${name(over.component)} held requests back: ${count(over.arrivals)} a second asked at the busiest second, and its limit is ${count(over.capacity)} a second. ${what}`
  // Something behind it that can't cope matters more.
  return found.component === null
    ? { component: over.component, text: `${text} ${found.text}` }
    : { component: found.component, text: `${found.text} ${text}` }
}

function findOverload(
  peaks: Peak[],
  slow: Slow[],
  models: Record<string, NodeModel>,
  name: (id: string) => string,
  refusal?: Refusal,
  calm = 'No bottleneck. The',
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
    text = `${calm} busiest component is ${name(component)}, at ${percent(used)}.`
  }

  // Slow without being overloaded: say where the time goes.
  if (used < FULL) {
    for (const { label, component } of slow) {
      text += ` ${label} is over its p99 target, mostly because of ${name(component)}.`
    }
  }
  return { component: used >= CLOSE ? component : null, text }
}
