// A working answer that earns all three stars. Show solution shows it.
import type { ComponentType } from '../../catalog/types.ts'
import type { Project } from '../../engine/project.ts'
import { payments } from './index.ts'

export const solutionCode: Partial<Record<ComponentType, string>> = {
  'api-gateway': `async function handle(req, send, memory) {
  return await send('lb', req)
}
`,

  'app-server': `async function handle(req, send, memory) {
  if (req.path !== '/pay') return { status: 404, body: 'Not found' }

  let paid
  for (let tries = 1; tries <= 3; tries++) {
    // The order is the key, the same on every try and every press of Pay, so
    // the money is taken once however often this is asked.
    const charge = { op: 'charge', order: req.order, amount: req.amount, key: req.order }
    paid = await send('pay', charge)
    // A yes (200) and a no (402) are both final. Anything else is tried again.
    if (paid.status === 200 || paid.status === 402) break
  }
  if (paid.status !== 200) return paid

  const value = { status: 'paid' }
  const saved = await send('db', { op: 'put', key: 'order:' + req.order, value })
  return saved.status === 200 ? { status: 200, body: { status: 'paid' } } : saved
}
`,
}

export const solutionPython: Partial<Record<ComponentType, string>> = {
  'api-gateway': `async def handle(req, send, memory):
    return await send('lb', req)
`,

  'app-server': `async def handle(req, send, memory):
    if req['path'] != '/pay':
        return {'status': 404, 'body': 'Not found'}

    paid = None
    for tries in range(3):
        # The order is the key, the same on every try and every press of Pay, so
        # the money is taken once however often this is asked.
        charge = {'op': 'charge', 'order': req['order'], 'amount': req['amount'], 'key': req['order']}
        paid = await send('pay', charge)
        # A yes (200) and a no (402) are both final. Anything else is tried again.
        if paid['status'] == 200 or paid['status'] == 402:
            break
    if paid['status'] != 200:
        return paid

    value = {'status': 'paid'}
    saved = await send('db', {'op': 'put', 'key': 'order:' + req['order'], 'value': value})
    return {'status': 200, 'body': {'status': 'paid'}} if saved['status'] == 200 else saved
`,
}

const solutionSettings: Partial<Record<ComponentType, Record<string, unknown>>> = {
  'app-server': { instances: 2, zones: '2' },
}

export function referenceProject(): Project {
  const start = payments.createProject()
  const startOf = (type: ComponentType) =>
    start.nodes.find((node) => node.type === type)?.params.aws ?? {}
  const node = (id: string, type: ComponentType, x: number, y: number) => ({
    id,
    type,
    x,
    y,
    params: { aws: solutionSettings[type] ?? startOf(type), azure: {} },
    ...(solutionCode[type] && { code: solutionCode[type], python: solutionPython[type] }),
  })
  const edge = (from: string, to: string) => ({ from, to })

  return {
    ...start,
    nodes: [
      node('users', 'users', 0, 0),
      node('gateway', 'api-gateway', 220, 0),
      node('lb', 'load-balancer', 440, 0),
      node('app', 'app-server', 660, 0),
      node('db', 'database', 880, -70),
      node('pay', 'payment', 880, 70),
    ],
    edges: [
      edge('users', 'gateway'),
      edge('gateway', 'lb'),
      edge('lb', 'app'),
      edge('app', 'db'),
      edge('app', 'pay'),
    ],
  }
}
