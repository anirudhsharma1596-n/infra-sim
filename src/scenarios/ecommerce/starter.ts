import type { ComponentType } from '../../catalog/types.ts'

export const starterCode: Partial<Record<ComponentType, string>> = {
  'api-gateway': `// Requests from Users arrive here, each with { token }, the user's name.
async function handle(req, send, memory) {
  return await send('app', req)
}
`,

  'app-server': `// The shop. Requests, each with { token }:
//   { path: '/products' }   { path: '/product/3' }   { path: '/cart', item: 3 }
//   { path: '/order', item: 3 }   { path: '/orders' } for the user's order
// The database holds 'products' and 'product:<id>'. Keep carts under
// 'cart:<token>' and orders under 'order:<token>'.
async function handle(req, send, memory) {
  if (req.path === '/products') {
    return await send('db', { op: 'get', key: 'products' })
  }
  return { status: 404, body: 'Not built yet' }
}
`,
}

/** For an app server that a queue points to. */
export const consumerCode = `// Messages from the queue arrive here, as whatever was put on it.
// Answer 2xx once the work is done. Answer anything else, and the message is
// given out again later.
async function handle(message, send, memory) {
  return { status: 200, body: null }
}
`

/** The same in Python. */
export const pythonStarterCode: Partial<Record<ComponentType, string>> = {
  'api-gateway': `# Requests from Users arrive here, each with req['token'], the user's name.
async def handle(req, send, memory):
    return await send('app', req)
`,

  'app-server': `# The shop. Requests, each with 'token':
#   {'path': '/products'}   {'path': '/product/3'}   {'path': '/cart', 'item': 3}
#   {'path': '/order', 'item': 3}   {'path': '/orders'} for the user's order
# The database holds 'products' and 'product:<id>'. Keep carts under
# 'cart:<token>' and orders under 'order:<token>'.
async def handle(req, send, memory):
    if req['path'] == '/products':
        return await send('db', {'op': 'get', 'key': 'products'})
    return {'status': 404, 'body': 'Not built yet'}
`,
}

export const pythonConsumerCode = `# Messages from the queue arrive here, as whatever was put on it.
# Answer 2xx once the work is done. Answer anything else, and the message is
# given out again later.
async def handle(message, send, memory):
    return {'status': 200, 'body': None}
`
