// A working answer, used to check that the tests can all pass. The app itself
// doesn't show it.
import type { ComponentType } from '../../catalog/types.ts'
import type { Project } from '../../engine/project.ts'
import { shortener } from './index.ts'

export const solutionCode: Partial<Record<ComponentType, string>> = {
  'api-gateway': `async function handle(req, send, memory) {
  return await send('lb', req)
}
`,

  'app-server': `// A short code worked out from the address, so the same one gets the same code.
function codeFor(url) {
  let number = 2166136261
  for (const letter of url) number = Math.imul(number ^ letter.charCodeAt(0), 16777619)
  return (number >>> 0).toString(36)
}

async function handle(req, send, memory) {
  if (req.path === '/shorten') {
    if (!req.url) return { status: 400, body: 'Send a url' }
    const code = codeFor(req.url)
    const saved = await send('db', { op: 'put', key: 'link:' + code, value: req.url })
    return saved.status === 200 ? { status: 201, body: { code } } : saved
  }

  const key = 'link:' + req.path.slice(1)
  const cached = await send('cache', { op: 'get', key })
  if (cached.status === 200) return { status: 302, body: cached.body }

  const found = await send('db', { op: 'get', key })
  if (found.status !== 200) return found
  await send('cache', { op: 'set', key, value: found.body, ttlSeconds: 3600 })
  return { status: 302, body: found.body }
}
`,
}

export const solutionPython: Partial<Record<ComponentType, string>> = {
  'api-gateway': `async def handle(req, send, memory):
    return await send('lb', req)
`,

  'app-server': `# A short code worked out from the address, so the same one gets the same code.
def code_for(url):
    number = 2166136261
    for letter in url:
        number = ((number ^ ord(letter)) * 16777619) & 0xFFFFFFFF

    digits = '0123456789abcdefghijklmnopqrstuvwxyz'
    code = ''
    while True:
        number, digit = divmod(number, 36)
        code = digits[digit] + code
        if not number:
            return code


async def handle(req, send, memory):
    if req['path'] == '/shorten':
        if not req.get('url'):
            return {'status': 400, 'body': 'Send a url'}
        code = code_for(req['url'])
        saved = await send('db', {'op': 'put', 'key': 'link:' + code, 'value': req['url']})
        return {'status': 201, 'body': {'code': code}} if saved['status'] == 200 else saved

    key = 'link:' + req['path'][1:]
    cached = await send('cache', {'op': 'get', 'key': key})
    if cached['status'] == 200:
        return {'status': 302, 'body': cached['body']}

    found = await send('db', {'op': 'get', 'key': key})
    if found['status'] != 200:
        return found
    await send('cache', {'op': 'set', 'key': key, 'value': found['body'], 'ttlSeconds': 3600})
    return {'status': 302, 'body': found['body']}
`,
}

const solutionSettings: Partial<Record<ComponentType, Record<string, unknown>>> = {
  'app-server': { instances: 6, zones: '2' },
  cache: { nodeType: 'cache.m7g.large', replicas: 1, zones: '2' },
  database: { rcu: 2000 },
}

export function referenceProject(): Project {
  const node = (id: string, type: ComponentType, x: number, y: number) => ({
    id,
    type,
    x,
    y,
    params: { aws: solutionSettings[type] ?? {}, azure: {} },
    ...(solutionCode[type] && { code: solutionCode[type], python: solutionPython[type] }),
  })
  const edge = (from: string, to: string) => ({ from, to })

  return {
    ...shortener.createProject(),
    nodes: [
      node('users', 'users', 0, 0),
      node('gateway', 'api-gateway', 240, 0),
      node('lb', 'load-balancer', 480, 0),
      node('app', 'app-server', 720, 0),
      node('cache', 'cache', 960, -60),
      node('db', 'database', 960, 60),
    ],
    edges: [
      edge('users', 'gateway'),
      edge('gateway', 'lb'),
      edge('lb', 'app'),
      edge('app', 'cache'),
      edge('app', 'db'),
    ],
  }
}
