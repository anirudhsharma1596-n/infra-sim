// A run seen part of the way through, as it is while it plays: nothing from
// later seconds.
import type { Event, LoadResult, NodeSummary, Payments, Tick } from './types.ts'

export interface SoFar {
  ticks: Tick[]
  events: Event[]
  summary: { nodes: Record<string, NodeSummary> }
}

/** The most each component had to do over these seconds. */
export function summariseNodes(ids: string[], ticks: Tick[]): Record<string, NodeSummary> {
  return Object.fromEntries(
    ids.map((id) => {
      const seen = ticks.map((tick) => tick.nodes[id]!)
      return [
        id,
        {
          peakArrivals: Math.max(...seen.map((node) => node.arrivals)),
          peakUtilisation: Math.max(...seen.map((node) => node.utilisation)),
          peakQueue: Math.max(...seen.map((node) => node.queue)),
          rejected: seen.reduce((total, node) => total + node.rejected, 0),
        },
      ]
    }),
  )
}

/** The money over these seconds, or null if none was ever taken. */
export function paymentTotals(ticks: Tick[]): Payments | null {
  const seen = ticks.flatMap((tick) => (tick.payments ? [tick.payments] : []))
  if (seen.length === 0) return null
  const total = (key: keyof Payments) => seen.reduce((sum, item) => sum + item[key], 0)
  return { charged: total('charged'), twice: total('twice'), toldFailed: total('toldFailed') }
}

/** What was tried again at one box, in its worst second. */
export interface Retried {
  component: string
  second: number
  /** Calls it was sent that second, and how many of them were tries again. */
  calls: number
  repeats: number
}

/** The boxes something was tried again on. */
export function retried(ticks: Tick[]): Retried[] {
  const worst = new Map<string, Retried>()
  for (const { second, nodes } of ticks) {
    for (const [component, { arrivals, repeats }] of Object.entries(nodes)) {
      // Less than half a call is the rounding of a model, not a call.
      if (!repeats || repeats < 0.5) continue
      // Sums of shares differ by a hair from one second to the next.
      if (repeats <= (worst.get(component)?.repeats ?? 0) + 1e-6) continue
      worst.set(component, { component, second, calls: arrivals, repeats })
    }
  }
  return [...worst.values()]
}

/** The run up to and including this second. */
export function soFar(result: LoadResult, second: number): SoFar {
  const ticks = result.ticks.slice(0, second + 1)
  return {
    ticks,
    events: result.events.filter((event) => event.second <= second),
    summary: { nodes: summariseNodes(Object.keys(result.summary.nodes), ticks) },
  }
}
