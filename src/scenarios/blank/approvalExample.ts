// A worked example of failures and approval: a loop that looks an order up, at
// the second try as the lookup is set to fail once, refunds it only once a
// person has said yes, and writes the reply. The user isn't kept waiting for the
// person: they are told to wait, and the rest happens afterwards.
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

const lookup = `async function handle(req, send) {
  return await send('db', { op: 'get', key: 'order:' + req.id })
}
`

const lookupPython = `async def handle(req, send, memory):
    return await send('db', {'op': 'get', 'key': 'order:' + str(req['id'])})
`

const refund = `async function handle(req, send) {
  // Never refund without knowing which order.
  if (!req.id) return { status: 400, body: 'Which order?' }
  await send('db', { op: 'put', key: 'refund:' + req.id, value: { order: req.id } })
  return { status: 200, body: { refunded: req.id } }
}
`

const refundPython = `async def handle(req, send, memory):
    # Never refund without knowing which order.
    if not req.get('id'):
        return {'status': 400, 'body': 'Which order?'}
    key = 'refund:' + str(req['id'])
    await send('db', {'op': 'put', 'key': key, 'value': {'order': req['id']}})
    return {'status': 200, 'body': {'refunded': req['id']}}
`

export function approvalExample(): Project {
  const node = (
    id: string,
    type: ComponentType,
    x: number,
    y: number,
    extra: Partial<ProjectNode> = {},
  ): ProjectNode => ({ id, type, x, y, params: { aws: {}, azure: {} }, ...extra })
  const edge = (from: string, to: string) => ({ from, to })

  return tidyLoops({
    ...createBlankProject(),
    nodes: [
      node('users', 'users', 0, 150),
      node('gateway', 'api-gateway', 230, 150, { code: gateway, python: gatewayPython }),
      node('loop', 'agent-loop', 480, -10),
      node('order-lookup', 'tool', 0, 1, {
        loop: 'loop',
        step: 1,
        first: 1,
        tries: 3,
        name: 'Order lookup',
        code: lookup,
        python: lookupPython,
        params: { aws: { failsFirst: 1 }, azure: {} },
      }),
      node('refund', 'tool', 0, 2, {
        loop: 'loop',
        step: 2,
        approval: 'yes',
        name: 'Refund',
        description: 'Refunds an order',
        code: refund,
        python: refundPython,
      }),
      node('ai', 'ai-model', 0, 3, { loop: 'loop', step: 3 }),
      node('db', 'database', 820, 25),
    ],
    edges: [
      edge('users', 'gateway'),
      edge('gateway', 'loop'),
      edge('loop', 'order-lookup'),
      edge('loop', 'refund'),
      edge('loop', 'ai'),
      edge('order-lookup', 'db'),
      edge('refund', 'db'),
    ],
    requests: [
      {
        name: 'refund',
        path: '/refund',
        varies: 'items',
        body: JSON.stringify({ id: 7, question: 'Please refund my order' }),
        p99Ms: 5000,
        // The user is told to wait for the person.
        expect: 202,
      },
    ],
    records: JSON.stringify({ 'order:7': { id: 7, total: 40 } }, null, 2),
    traffic: { ...createBlankProject().traffic, mix: { refund: 1 } },
  })
}
