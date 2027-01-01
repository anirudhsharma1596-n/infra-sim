// A worked example for the blank canvas: an agent that answers a question about
// an order. It searches passages about it, then asks a model, which uses a tool.
import type { ComponentType } from '../../catalog/types.ts'
import type { Project } from '../../engine/project.ts'
import { createBlankProject } from './index.ts'

const gateway = `async function handle(req, send) {
  return await send('agent', req)
}
`

const agent = `async function handle(req, send) {
  // 1. Turn the question into a vector, and find passages about it.
  const embedded = await send('embed', { op: 'embed', text: req.question })
  if (embedded.status !== 200) return embedded
  const found = await send('vectors', { op: 'search', vector: embedded.body.vector, k: 3 })
  if (found.status !== 200) return found

  const messages = [
    { role: 'system', content: found.body.matches },
    { role: 'user', content: req.question },
  ]

  // 2. The model asks for a tool, we run it, and it looks again.
  for (let step = 0; step < 5; step++) {
    const reply = await send('ai', { op: 'chat', messages, tools: ['tool'] })
    if (reply.status !== 200) return reply
    if (reply.body.answer) return { status: 200, body: { answer: reply.body.answer } }

    const result = await send(reply.body.tool, { id: req.id })
    messages.push({ role: 'tool', content: result.body })
  }
  return { status: 500, body: 'The model never finished' }
}
`

const tool = `async function handle(req, send) {
  // Looks up the order the agent is asked about.
  return await send('db', { op: 'get', key: 'order:' + req.id })
}
`

const gatewayPython = `async def handle(req, send, memory):
    return await send('agent', req)
`

const agentPython = `async def handle(req, send, memory):
    # 1. Turn the question into a vector, and find passages about it.
    embedded = await send('embed', {'op': 'embed', 'text': req['question']})
    if embedded['status'] != 200:
        return embedded
    search = {'op': 'search', 'vector': embedded['body']['vector'], 'k': 3}
    found = await send('vectors', search)
    if found['status'] != 200:
        return found

    messages = [
        {'role': 'system', 'content': found['body']['matches']},
        {'role': 'user', 'content': req['question']},
    ]

    # 2. The model asks for a tool, we run it, and it looks again.
    for step in range(5):
        reply = await send('ai', {'op': 'chat', 'messages': messages, 'tools': ['tool']})
        if reply['status'] != 200:
            return reply
        if reply['body'].get('answer'):
            return {'status': 200, 'body': {'answer': reply['body']['answer']}}

        result = await send(reply['body']['tool'], {'id': req['id']})
        messages.append({'role': 'tool', 'content': result['body']})
    return {'status': 500, 'body': 'The model never finished'}
`

const toolPython = `async def handle(req, send, memory):
    # Looks up the order the agent is asked about.
    return await send('db', {'op': 'get', 'key': 'order:' + req['id']})
`

export function exampleProject(): Project {
  const node = (
    id: string,
    type: ComponentType,
    x: number,
    y: number,
    code?: string,
    python?: string,
  ) => ({
    id,
    type,
    x,
    y,
    params: { aws: {}, azure: {} },
    ...(code && { code, python }),
  })
  const edge = (from: string, to: string) => ({ from, to })

  return {
    ...createBlankProject(),
    nodes: [
      node('users', 'users', 0, 150),
      node('gateway', 'api-gateway', 230, 150, gateway, gatewayPython),
      node('agent', 'agent', 460, 150, agent, agentPython),
      node('embed', 'embedding-model', 720, 0),
      node('vectors', 'vector-db', 720, 100),
      node('ai', 'ai-model', 720, 200),
      node('tool', 'tool', 720, 300, tool, toolPython),
      node('db', 'database', 960, 300),
    ],
    edges: [
      edge('users', 'gateway'),
      edge('gateway', 'agent'),
      edge('agent', 'embed'),
      edge('agent', 'vectors'),
      edge('agent', 'ai'),
      edge('agent', 'tool'),
      edge('tool', 'db'),
    ],
    records: JSON.stringify(
      { 'order:7': { status: 'shipped' }, 'order:8': { status: 'packing' } },
      null,
      2,
    ),
  }
}
