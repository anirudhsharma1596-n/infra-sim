import type { NodeModel } from '../engine/load/types.ts'
import type { ComponentType } from '../catalog/types.ts'
import { count } from './format.ts'

/** The size the load test works with for a component, in words. */
export function describeSize(type: ComponentType, model: NodeModel): string {
  const each = `${count(model.serviceMs)} ms each`
  if (model.kind === 'limit') {
    const reads = count(Math.floor(model.readRps))
    const writes = Math.floor(model.writeRps)
    const rate = writes ? `${reads} reads/s and ${count(writes)} writes/s` : `${reads} requests/s`
    return `${rate}, ${each}. The excess is turned away.`
  }
  const { instances, servers, queueMax, memoryItems, maxRps } = model
  let text = `${count(instances)} × ${count(servers / instances)} requests at once, ${each}. Up to ${count(queueMax)} can wait.`
  if (maxRps !== undefined) text += ` No more than ${count(maxRps)} requests/s.`
  if (memoryItems) {
    text +=
      type === 'cache'
        ? ` Holds ${count(memoryItems)} items.`
        : ` Keeps ${count(memoryItems)} items in memory.`
  }
  return text
}
