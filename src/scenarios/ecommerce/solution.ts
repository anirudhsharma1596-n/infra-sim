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

export function referenceProject(): Project {
  const node = (
    id: string,
    type: ComponentType,
    x: number,
    y: number,
    aws: Record<string, unknown> = {},
    code?: string,
  ) => ({ id, type, x, y, params: { aws, azure: {} }, ...(code && { code }) })
  const edge = (from: string, to: string) => ({ from, to })

  return {
    ...shop.createProject(),
    nodes: [
      node('users', 'users', 0, 0),
      node('gateway', 'api-gateway', 240, 0, {}, solutionCode.gateway),
      node('lb', 'load-balancer', 480, 0),
      node('app', 'app-server', 720, 0, { instances: 4, zones: '2' }, solutionCode.app),
      node('cache', 'cache', 960, -120, { replicas: 1, zones: '2' }),
      node('db', 'database', 1440, 0, { wcu: 1000 }),
      node('queue', 'queue', 960, 120, { concurrency: 300 }),
      node('app2', 'app-server', 1200, 120, { zones: '2' }, solutionCode.worker),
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
