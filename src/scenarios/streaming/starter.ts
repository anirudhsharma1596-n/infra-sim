// The code each component starts with. It works for the easy tests only.
import type { ComponentType } from '../../catalog/types.ts'

export const starterCode: Partial<Record<ComponentType, string>> = {
  'api-gateway': `// Requests from Users arrive here, for example:
//   { path: '/catalog', token: 'alice' }
// The token is the user's name. Return { status, body }.
async function handle(req, send, memory) {
  return await send('app', req)
}
`,

  cdn: `// Video requests arrive here, for example: { path: '/video/7' }
// memory.get(key) and memory.set(key, value) keep things between requests.
async function handle(req, send, memory) {
  return await send('storage', { op: 'get', key: req.path })
}
`,

  'app-server': `// Requests: { path: '/catalog', token } and { path: '/recommend', token }
// The database holds 'catalog', 'popular' and 'history:<token>'.
async function handle(req, send, memory) {
  if (req.path === '/catalog') {
    return await send('db', { op: 'get', key: 'catalog' })
  }
  return { status: 404, body: 'Not found' }
}
`,
}

/** The same in Python. */
export const pythonStarterCode: Partial<Record<ComponentType, string>> = {
  'api-gateway': `# Requests from Users arrive here, for example:
#   {'path': '/catalog', 'token': 'alice'}
# The token is the user's name. Return {'status': ..., 'body': ...}.
async def handle(req, send, memory):
    return await send('app', req)
`,

  cdn: `# Video requests arrive here, for example: {'path': '/video/7'}
# memory.get(key) and memory.set(key, value) keep things between requests.
async def handle(req, send, memory):
    return await send('storage', {'op': 'get', 'key': req['path']})
`,

  'app-server': `# Requests: {'path': '/catalog', 'token': ...} and {'path': '/recommend', 'token': ...}
# The database holds 'catalog', 'popular' and 'history:<token>'.
async def handle(req, send, memory):
    if req['path'] == '/catalog':
        return await send('db', {'op': 'get', 'key': 'catalog'})
    return {'status': 404, 'body': 'Not found'}
`,
}
