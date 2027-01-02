// A working answer that earns all three stars. Show solution shows it.
import type { ComponentType } from '../../catalog/types.ts'
import type { Project } from '../../engine/project.ts'
import { orders } from './index.ts'

export const solutionCode = {
  checkout: `async function handle(req, send, memory) {
  if (!req.token) return { status: 401, body: 'Please log in' }
  const key = 'order:' + req.token

  if (req.path === '/order') {
    const order = { item: req.item, status: 'placed' }
    const saved = await send('db', { op: 'put', key, value: order })
    if (saved.status !== 200) return saved

    // One message, however many want to hear it.
    const told = await send('topic', { user: req.token, item: req.item })
    return told.status === 202 ? { status: 202, body: 'Order received' } : told
  }

  if (req.path === '/status') return await send('db', { op: 'get', key })

  return { status: 404, body: 'Not found' }
}
`,

  // Each answers with what the provider said, so a failure is tried again.
  email: `async function handle(order, send, memory) {
  return await send('mail', { op: 'email', to: order.user, text: 'We have your order.' })
}
`,

  sms: `async function handle(order, send, memory) {
  return await send('mail', { op: 'sms', to: order.user, text: 'We have your order.' })
}
`,

  warehouse: `async function handle(order, send, memory) {
  const value = { item: order.item, status: 'packing' }
  return await send('db', { op: 'put', key: 'order:' + order.user, value })
}
`,
}

export const solutionPython = {
  checkout: `async def handle(req, send, memory):
    if not req.get('token'):
        return {'status': 401, 'body': 'Please log in'}
    key = 'order:' + req['token']

    if req['path'] == '/order':
        order = {'item': req.get('item'), 'status': 'placed'}
        saved = await send('db', {'op': 'put', 'key': key, 'value': order})
        if saved['status'] != 200:
            return saved

        # One message, however many want to hear it.
        told = await send('topic', {'user': req['token'], 'item': req.get('item')})
        if told['status'] == 202:
            return {'status': 202, 'body': 'Order received'}
        return told

    if req['path'] == '/status':
        return await send('db', {'op': 'get', 'key': key})

    return {'status': 404, 'body': 'Not found'}
`,

  email: `async def handle(order, send, memory):
    message = {'op': 'email', 'to': order['user'], 'text': 'We have your order.'}
    return await send('mail', message)
`,

  sms: `async def handle(order, send, memory):
    message = {'op': 'sms', 'to': order['user'], 'text': 'We have your order.'}
    return await send('mail', message)
`,

  warehouse: `async def handle(order, send, memory):
    value = {'item': order['item'], 'status': 'packing'}
    return await send('db', {'op': 'put', 'key': 'order:' + order['user'], 'value': value})
`,
}

export function referenceProject(): Project {
  const node = (
    id: string,
    type: ComponentType,
    x: number,
    y: number,
    aws: Record<string, unknown> = {},
    written?: keyof typeof solutionCode,
  ) => ({
    id,
    type,
    x,
    y,
    params: { aws, azure: {} },
    ...(written && { code: solutionCode[written], python: solutionPython[written] }),
  })
  const edge = (from: string, to: string) => ({ from, to })

  return {
    ...orders.createProject(),
    nodes: [
      node('users', 'users', 0, 0),
      node('lb', 'load-balancer', 240, 0),
      node('app', 'app-server', 480, 0, { zones: '2' }, 'checkout'),
      node('topic', 'notifications', 720, 0),
      // The warehouse's row is on top, to leave the line to the database clear.
      node('queue', 'queue', 960, 0, { concurrency: 300 }),
      node('queue2', 'queue', 960, 130, { concurrency: 300 }),
      node('queue3', 'queue', 960, -130, { concurrency: 50 }),
      node('app2', 'app-server', 1200, 0, { zones: '2' }, 'email'),
      node('app3', 'app-server', 1200, 130, { zones: '2' }, 'sms'),
      node('app4', 'app-server', 1200, -130, { zones: '2' }, 'warehouse'),
      node('mail', 'email-sms', 1440, 65),
      node('db', 'database', 1440, -130, { rcu: 1200, wcu: 1000 }),
    ],
    edges: [
      edge('users', 'lb'),
      edge('lb', 'app'),
      edge('app', 'db'),
      edge('app', 'topic'),
      edge('topic', 'queue'),
      edge('topic', 'queue2'),
      edge('topic', 'queue3'),
      edge('queue', 'app2'),
      edge('queue2', 'app3'),
      edge('queue3', 'app4'),
      edge('app2', 'mail'),
      edge('app3', 'mail'),
      edge('app4', 'db'),
    ],
  }
}
