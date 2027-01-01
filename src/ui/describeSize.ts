import { capacityOf } from '../engine/load/cluster.ts'
import type { NodeModel } from '../engine/load/types.ts'
import type { ComponentType } from '../catalog/types.ts'
import { count } from './format.ts'

/** The size the load test works with for a component, in words. */
export function describeSize(type: ComponentType, model: NodeModel): string {
  if (model.kind === 'function') {
    const own = `${Math.round(model.serviceMs)} ms of your code`
    return `Up to ${count(model.concurrency)} run at once. Each lasts ${own} plus whatever it waits for, and is stopped after ${count(model.timeoutMs / 1000)} s.`
  }
  if (model.kind === 'cluster') {
    const { reads, writes } = capacityOf(model)
    const rate = `${count(Math.floor(reads))} reads/s and ${count(Math.floor(writes))} writes/s`
    return `${rate}, ${model.readMs} ms a read and ${model.writeMs} ms a write. Up to ${count(model.queueMax)} can wait.`
  }
  const each = `${count(model.serviceMs)} ms each`
  if (model.kind === 'queue') {
    return `Takes each message in ${count(model.serviceMs)} ms. Up to ${count(model.concurrency)} are handled at once.`
  }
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
