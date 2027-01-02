// A worked example of an Agent Loop whose model picks. It always looks up the
// customer first. Then the model chooses from two tools by their descriptions, so
// what runs depends on the question. Changed to "Your numbers", it runs all three
// lookups at once and then asks the model, so the two can be compared.
import type { ComponentType } from '../../catalog/types.ts'
import { tidyLoops } from '../../engine/loop.ts'
import type { Project, ProjectNode } from '../../engine/project.ts'
import { createBlankProject } from './index.ts'

const gateway = `async function handle(req, send) {
  return await send('loop', req)
}
`

const gatewayPython = `async def handle(req, send, memory):
    return await send('loop', req)
`

/** A tool that reads one record about whoever or whatever is asked about. */
const reads = (kind: string) => ({
  code: `async function handle(req, send) {
  return await send('db', { op: 'get', key: '${kind}:' + req.id })
}
`,
  python: `async def handle(req, send, memory):
    return await send('db', {'op': 'get', 'key': '${kind}:' + req['id']})
`,
})

export function dynamicExample(): Project {
  const node = (
    id: string,
    type: ComponentType,
    x: number,
    y: number,
    extra: Partial<ProjectNode> = {},
  ): ProjectNode => ({ id, type, x, y, params: { aws: {}, azure: {} }, ...extra })
  /**
   * A box in the loop. Its place there comes from its numbers, and `order` settles
   * it among boxes that have none.
   */
  const inside = (
    id: string,
    type: ComponentType,
    order: number,
    step: number,
    extra?: Partial<ProjectNode>,
  ) => node(id, type, 0, order, { loop: 'loop', step, ...extra })
  const edge = (from: string, to: string) => ({ from, to })
  const request = (name: string, question: string) => ({
    name,
    path: `/${name}`,
    varies: 'items' as const,
    body: JSON.stringify({ question }),
    p99Ms: 8000,
    expect: 200,
  })
  const records = [7, 8].flatMap((id) => [
    [`customer:${id}`, { name: id === 7 ? 'Ana' : 'Ben' }],
    [`order:${id}`, { status: id === 7 ? 'shipped' : 'packing' }],
    [`stock:${id}`, { left: id === 7 ? 3 : 0 }],
  ])

  return tidyLoops({
    ...createBlankProject(),
    nodes: [
      node('users', 'users', 0, 150),
      node('gateway', 'api-gateway', 230, 150, { code: gateway, python: gatewayPython }),
      node('loop', 'agent-loop', 480, -40, {
        params: { aws: { mode: 'dynamic' }, azure: {} },
      }),
      inside('customer-lookup', 'tool', 1, 1, {
        name: 'Customer lookup',
        first: 1,
        ...reads('customer'),
      }),
      inside('ai', 'ai-model', 2, 2),
      inside('order-lookup', 'tool', 3, 1, {
        name: 'Order lookup',
        description: 'Finds where a parcel is',
        ...reads('order'),
      }),
      inside('stock-check', 'tool', 4, 1, {
        name: 'Stock check',
        description: 'Counts the items left in the warehouse',
        ...reads('stock'),
      }),
      node('db', 'database', 820, 175),
    ],
    edges: [
      edge('users', 'gateway'),
      edge('gateway', 'loop'),
      edge('loop', 'customer-lookup'),
      edge('loop', 'ai'),
      edge('loop', 'order-lookup'),
      edge('loop', 'stock-check'),
      edge('customer-lookup', 'db'),
      edge('order-lookup', 'db'),
      edge('stock-check', 'db'),
    ],
    requests: [
      request('order', 'Where is my order?'),
      request('both', 'Where is my order, and is the shirt in stock?'),
    ],
    records: JSON.stringify(Object.fromEntries(records), null, 2),
    traffic: { ...createBlankProject().traffic, mix: { order: 3, both: 1 } },
  })
}
