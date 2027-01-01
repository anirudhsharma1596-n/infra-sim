// A run seen part of the way through, as it is while it plays: nothing from
// later seconds.
import type { Event, LoadResult, NodeSummary, Tick } from './types.ts'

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

/** The run up to and including this second. */
export function soFar(result: LoadResult, second: number): SoFar {
  const ticks = result.ticks.slice(0, second + 1)
  return {
    ticks,
    events: result.events.filter((event) => event.second <= second),
    summary: { nodes: summariseNodes(Object.keys(result.summary.nodes), ticks) },
  }
}
