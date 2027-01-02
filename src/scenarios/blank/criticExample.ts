// A worked example of a check: an Agent Loop that looks an order up and writes a
// reply, and a second LLM that passes the reply or sends it round again. The
// model is scripted, so the check says no as often as it is set to.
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
    return await send('db', {'op': 'get', 'key': 'order:' + req['id']})
`

export function criticExample(): Project {
  const node = (
    id: string,
    type: ComponentType,
    x: number,
    y: number,
    extra: Partial<ProjectNode> = {},
  ): ProjectNode => ({ id, type, x, y, params: { aws: {}, azure: {} }, ...extra })
  const edge = (from: string, to: string) => ({ from, to })
  const records = [7, 8].map((id) => [`order:${id}`, { status: id === 7 ? 'shipped' : 'packing' }])

  return tidyLoops({
    ...createBlankProject(),
    nodes: [
      node('users', 'users', 0, 150),
      node('gateway', 'api-gateway', 230, 150, { code: gateway, python: gatewayPython }),
      node('loop', 'agent-loop', 480, -10),
      node('order-lookup', 'tool', 0, 1, {
        loop: 'loop',
        step: 1,
        name: 'Order lookup',
        code: lookup,
        python: lookupPython,
      }),
      node('ai', 'ai-model', 0, 2, { loop: 'loop', step: 2 }),
      node('ai2', 'ai-model', 0, 3, {
        loop: 'loop',
        critic: true,
        params: { aws: { rejects: 2 }, azure: {} },
      }),
      node('db', 'database', 820, 25),
    ],
    edges: [
      edge('users', 'gateway'),
      edge('gateway', 'loop'),
      edge('loop', 'order-lookup'),
      edge('loop', 'ai'),
      edge('loop', 'ai2'),
      edge('order-lookup', 'db'),
    ],
    requests: [
      {
        name: 'reply',
        path: '/reply',
        varies: 'items',
        body: JSON.stringify({ question: 'Write a reply about where my order is' }),
        p99Ms: 15000,
        expect: 200,
      },
    ],
    records: JSON.stringify(Object.fromEntries(records), null, 2),
    traffic: { ...createBlankProject().traffic, mix: { reply: 1 } },
  })
}
