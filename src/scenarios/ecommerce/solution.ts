// A working answer, used to check that the tests can all pass. The app itself
// doesn't show it.
import type { ComponentType } from '../../catalog/types.ts'
import type { Project } from '../../engine/project.ts'
import { shop } from './index.ts'

export const solutionCode = {
  gateway: `async function handle(req, send, memory) {
  if (!req.token) return { status: 401, body: 'Please log in' }
  return await send('lb', req)
}
`,

  app: `async function handle(req, send, memory) {
  if (req.path === '/products' || req.path.startsWith('/product/')) {
    const key = req.path === '/products' ? 'products' : 'product:' + req.path.split('/')[2]
    const cached = await send('cache', { op: 'get', key })
    if (cached.status === 200) return cached

    const found = await send('db', { op: 'get', key })
    if (found.status === 200) {
      await send('cache', { op: 'set', key, value: found.body, ttlSeconds: 60 })
    }
    return found
  }

  if (req.path === '/cart') {
    return await send('db', { op: 'put', key: 'cart:' + req.token, value: [req.item] })
  }

  if (req.path === '/order') {
    const saved = await send('db', {
      op: 'put',
      key: 'order:' + req.token,
      value: { item: req.item, status: 'waiting' },
    })
    if (saved.status !== 200) return saved

    const queued = await send('queue', { user: req.token, item: req.item })
    return queued.status === 202 ? { status: 202, body: 'Order received' } : queued
  }

  if (req.path === '/orders') {
    return await send('db', { op: 'get', key: 'order:' + req.token })
  }

  return { status: 404, body: 'Not found' }
}
`,

  worker: `async function handle(order, send, memory) {
  const paid = await send('pay', { op: 'charge', order: order.user, amount: 20 })
  // Answering with the failure leaves the order on the queue, to be tried again.
  if (paid.status !== 200) return paid

  return await send('db', {
    op: 'put',
    key: 'order:' + order.user,
    value: { item: order.item, status: 'paid' },
  })
}
`,
}

export const solutionPython = {
  gateway: `async def handle(req, send, memory):
    if not req.get('token'):
        return {'status': 401, 'body': 'Please log in'}
    return await send('lb', req)
`,

  app: `async def handle(req, send, memory):
    path = req['path']
    if path == '/products' or path.startswith('/product/'):
        key = 'products' if path == '/products' else 'product:' + path.split('/')[2]
        cached = await send('cache', {'op': 'get', 'key': key})
        if cached['status'] == 200:
            return cached

        found = await send('db', {'op': 'get', 'key': key})
        if found['status'] == 200:
            await send('cache', {'op': 'set', 'key': key, 'value': found['body'], 'ttlSeconds': 60})
        return found

    if path == '/cart':
        key = 'cart:' + req['token']
        return await send('db', {'op': 'put', 'key': key, 'value': [req.get('item')]})

    if path == '/order':
        order = {'item': req.get('item'), 'status': 'waiting'}
        saved = await send('db', {'op': 'put', 'key': 'order:' + req['token'], 'value': order})
        if saved['status'] != 200:
            return saved

        queued = await send('queue', {'user': req['token'], 'item': req.get('item')})
        if queued['status'] == 202:
            return {'status': 202, 'body': 'Order received'}
        return queued

    if path == '/orders':
        return await send('db', {'op': 'get', 'key': 'order:' + req['token']})

    return {'status': 404, 'body': 'Not found'}
`,

  worker: `async def handle(order, send, memory):
    paid = await send('pay', {'op': 'charge', 'order': order['user'], 'amount': 20})
    # Answering with the failure leaves the order on the queue, to be tried again.
    if paid['status'] != 200:
        return paid

    value = {'item': order['item'], 'status': 'paid'}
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
    ...shop.createProject(),
    nodes: [
      node('users', 'users', 0, 0),
      node('gateway', 'api-gateway', 240, 0, {}, 'gateway'),
      node('lb', 'load-balancer', 480, 0),
      node('app', 'app-server', 720, 0, { instances: 4, zones: '2' }, 'app'),
      node('cache', 'cache', 960, -120, { replicas: 1, zones: '2' }),
      node('db', 'database', 1440, 0, { wcu: 1000 }),
      node('queue', 'queue', 960, 120, { concurrency: 300 }),
      node('app2', 'app-server', 1200, 120, { zones: '2' }, 'worker'),
      node('pay', 'payment', 1440, 140),
    ],
    edges: [
      edge('users', 'gateway'),
      edge('gateway', 'lb'),
      edge('lb', 'app'),
      edge('app', 'cache'),
      edge('app', 'db'),
      edge('app', 'queue'),
      edge('queue', 'app2'),
      edge('app2', 'pay'),
      edge('app2', 'db'),
    ],
  }
}
