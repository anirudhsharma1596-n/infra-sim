// A worked example of a supervisor: an Agent Loop whose model picks between two
// teams, each a loop of its own with its own LLM and tools. The refunds team is
// handed the user and answers them itself, so the supervisor isn't asked again.
import type { ComponentType } from '../../catalog/types.ts'
import { tidyLoops } from '../../engine/loop.ts'
import type { Project, ProjectNode } from '../../engine/project.ts'
import { createBlankProject } from './index.ts'

const gateway = `async function handle(req, send) {
  return await send('supervisor', req)
}
`

const gatewayPython = `async def handle(req, send, memory):
    return await send('supervisor', req)
`

/** A tool that reads one record about whatever is asked about. */
const reads = (kind: string) => ({
  code: `async function handle(req, send) {
  return await send('db', { op: 'get', key: '${kind}:' + req.id })
}
`,
  python: `async def handle(req, send, memory):
    return await send('db', {'op': 'get', 'key': '${kind}:' + req['id']})
`,
})

export function supervisorExample(): Project {
  const node = (
    id: string,
    type: ComponentType,
    x: number,
    y: number,
    extra: Partial<ProjectNode> = {},
  ): ProjectNode => ({ id, type, x, y, params: { aws: {}, azure: {} }, ...extra })
  /** A box in a loop. Its place there comes from the loop, and `order` settles it. */
  const inside = (
    loop: string,
    id: string,
    type: ComponentType,
    order: number,
    extra?: Partial<ProjectNode>,
  ) => node(id, type, order, order, { loop, step: order, ...extra })
  /** A loop whose model picks. */
  const picking = { params: { aws: { mode: 'dynamic' }, azure: {} } }
  const edge = (from: string, to: string) => ({ from, to })
  const request = (name: string, question: string) => ({
    name,
    path: `/${name}`,
    varies: 'items' as const,
    body: JSON.stringify({ question }),
    p99Ms: 15000,
    expect: 200,
  })
  const records = [7, 8].flatMap((id) => [
    [`order:${id}`, { status: id === 7 ? 'shipped' : 'packing' }],
    [`stock:${id}`, { left: id === 7 ? 3 : 0 }],
    [`refund:${id}`, { status: id === 7 ? 'sent' : 'waiting' }],
  ])

  return tidyLoops({
    ...createBlankProject(),
    nodes: [
      node('users', 'users', 0, 200),
      node('gateway', 'api-gateway', 230, 200, { code: gateway, python: gatewayPython }),
      node('supervisor', 'agent-loop', 480, -40, { name: 'Supervisor', ...picking }),
      inside('supervisor', 'ai', 'ai-model', 1),
      inside('supervisor', 'orders-team', 'agent-loop', 2, {
        name: 'Orders team',
        description: 'Finds orders and parcels',
        ...picking,
      }),
      inside('supervisor', 'refunds-team', 'agent-loop', 3, {
        name: 'Refunds team',
        description: 'Deals with refunds',
        handoff: true,
        ...picking,
      }),
      inside('orders-team', 'ai2', 'ai-model', 1),
      inside('orders-team', 'order-lookup', 'tool', 2, {
        name: 'Order lookup',
        description: 'Finds where a parcel is',
        ...reads('order'),
      }),
      inside('orders-team', 'stock-check', 'tool', 3, {
        name: 'Stock check',
        description: 'Counts the items left in the warehouse',
        ...reads('stock'),
      }),
      inside('refunds-team', 'ai3', 'ai-model', 1),
      inside('refunds-team', 'refund-status', 'tool', 2, {
        name: 'Refund status',
        description: 'Looks up how far a refund has got',
        ...reads('refund'),
      }),
      node('db', 'database', 1220, 200),
    ],
    edges: [
      edge('users', 'gateway'),
      edge('gateway', 'supervisor'),
      edge('supervisor', 'ai'),
      edge('supervisor', 'orders-team'),
      edge('supervisor', 'refunds-team'),
      edge('orders-team', 'ai2'),
      edge('orders-team', 'order-lookup'),
      edge('orders-team', 'stock-check'),
      edge('refunds-team', 'ai3'),
      edge('refunds-team', 'refund-status'),
      edge('order-lookup', 'db'),
      edge('stock-check', 'db'),
      edge('refund-status', 'db'),
    ],
    requests: [
      request('order', 'Where is my order?'),
      request('refund', 'Where is my refund?'),
      request('both', 'Where is my order, and where is my refund?'),
    ],
    records: JSON.stringify(Object.fromEntries(records), null, 2),
    traffic: { ...createBlankProject().traffic, mix: { order: 2, refund: 2, both: 1 } },
  })
}
