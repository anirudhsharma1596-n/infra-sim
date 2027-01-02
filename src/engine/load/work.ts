// The time a server spends running a DSA component. It adds to the request, and
// as it is all computing, a server gets through no more of it than it has vCPUs.
import type { NodeModel, Visit } from './types.ts'

/** The steps this visit takes in DSA components, over all its calls to them. */
export const stepsOf = (visit: Visit) =>
  visit.work?.reduce((total, item) => total + item.steps, 0) ?? 0

/**
 * How long one request holds a place on a pool of servers, with `workMs` of
 * computing on top of its usual time. Requests can wait for other things at the
 * same time, but each vCPU computes for only one of them at once.
 */
export function heldMs(model: Extract<NodeModel, { kind: 'pool' }>, workMs: number) {
  const whole = model.serviceMs + workMs
  if (!workMs || !model.vcpus) return whole
  const atOnce = model.servers / model.instances
  return Math.max(whole, (workMs * atOnce) / model.vcpus)
}
