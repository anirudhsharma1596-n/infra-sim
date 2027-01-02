// A worked example of an Agent Loop: a fixed job in three steps. It looks up an
// order, has a model write about it, then makes a PDF and sends an email at the
// same time.
import type { ComponentType } from '../../catalog/types.ts'
import { tidyLoops } from '../../engine/loop.ts'
import type { Project, ProjectNode } from '../../engine/project.ts'
import { createBlankProject } from './index.ts'

const gateway = `async function handle(req, send) {
  return await send('loop', req)
}
`

const lookup = `async function handle(req, send) {
  // Looks up the order the report is about.
  return await send('db', { op: 'get', key: 'order:' + req.id })
}
`

const pdf = `async function handle(req) {
  // Makes the PDF from what the LLM wrote.
  return { status: 200, body: { file: 'order.pdf', text: req.answer } }
}
`

const email = `async function handle(req, send) {
  return await send('mail', { op: 'email', to: 'team@example.com', text: req.answer })
}
`

const gatewayPython = `async def handle(req, send, memory):
    return await send('loop', req)
`

const lookupPython = `async def handle(req, send, memory):
    # Looks up the order the report is about.
    return await send('db', {'op': 'get', 'key': 'order:' + req['id']})
`

const pdfPython = `async def handle(req, send, memory):
    # Makes the PDF from what the LLM wrote.
    return {'status': 200, 'body': {'file': 'order.pdf', 'text': req['answer']}}
`

const emailPython = `async def handle(req, send, memory):
    message = {'op': 'email', 'to': 'team@example.com', 'text': req['answer']}
    return await send('mail', message)
`

export function loopExample(): Project {
  const node = (
    id: string,
    type: ComponentType,
    x: number,
    y: number,
    extra: Partial<ProjectNode> = {},
  ): ProjectNode => ({ id, type, x, y, params: { aws: {}, azure: {} }, ...extra })
  /** A box in the loop. Its place there comes from its number. */
  const step = (id: string, type: ComponentType, number: number, extra?: Partial<ProjectNode>) =>
    node(id, type, 0, number, { loop: 'loop', step: number, ...extra })
  const edge = (from: string, to: string) => ({ from, to })

  return tidyLoops({
    ...createBlankProject(),
    nodes: [
      node('users', 'users', 0, 150),
      node('gateway', 'api-gateway', 230, 150, { code: gateway, python: gatewayPython }),
      node('loop', 'agent-loop', 480, -40),
      step('order-lookup', 'tool', 1, {
        name: 'Order lookup',
        code: lookup,
        python: lookupPython,
      }),
      step('ai', 'ai-model', 2),
      step('pdf-generator', 'tool', 3, {
        name: 'PDF generator',
        params: { aws: { workMs: 800 }, azure: {} },
        code: pdf,
        python: pdfPython,
      }),
      step('send-email', 'tool', 3, { name: 'Send email', code: email, python: emailPython }),
      node('db', 'database', 820, 16),
      node('mail', 'email-sms', 820, 312),
    ],
    edges: [
      edge('users', 'gateway'),
      edge('gateway', 'loop'),
      edge('loop', 'order-lookup'),
      edge('loop', 'ai'),
      edge('loop', 'pdf-generator'),
      edge('loop', 'send-email'),
      edge('order-lookup', 'db'),
      edge('send-email', 'mail'),
    ],
    requests: [
      {
        name: 'report',
        path: '/report',
        varies: 'items',
        body: '{ "question": "Write up this order" }',
        p99Ms: 5000,
        expect: 200,
      },
    ],
    records: JSON.stringify(
      { 'order:7': { status: 'shipped' }, 'order:8': { status: 'packing' } },
      null,
      2,
    ),
    traffic: { ...createBlankProject().traffic, mix: { report: 1 } },
  })
}
