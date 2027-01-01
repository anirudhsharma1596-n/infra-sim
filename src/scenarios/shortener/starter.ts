import type { ComponentType } from '../../catalog/types.ts'

export const starterCode: Partial<Record<ComponentType, string>> = {
  'api-gateway': `// Requests from Users arrive here, for example: { path: '/docs' }
async function handle(req, send, memory) {
  return await send('app', req)
}
`,

  'app-server': `// Requests: { path: '/shorten', url } makes a short code for an address.
// { path: '/docs' } follows the code 'docs': answer 302 with the address.
// The database holds each address as 'link:<code>'.
async function handle(req, send, memory) {
  if (req.path === '/shorten') {
    return { status: 404, body: 'Not built yet' }
  }
  const found = await send('db', { op: 'get', key: 'link:' + req.path.slice(1) })
  return found.status === 200 ? { status: 302, body: found.body } : found
}
`,
}

/** The same in Python. */
export const pythonStarterCode: Partial<Record<ComponentType, string>> = {
  'api-gateway': `# Requests from Users arrive here, for example: {'path': '/docs'}
async def handle(req, send, memory):
    return await send('app', req)
`,

  'app-server': `# Requests: {'path': '/shorten', 'url': ...} makes a short code for an address.
# {'path': '/docs'} follows the code 'docs': answer 302 with the address.
# The database holds each address as 'link:<code>'.
async def handle(req, send, memory):
    if req['path'] == '/shorten':
        return {'status': 404, 'body': 'Not built yet'}
    found = await send('db', {'op': 'get', 'key': 'link:' + req['path'][1:]})
    if found['status'] == 200:
        return {'status': 302, 'body': found['body']}
    return found
`,
}
