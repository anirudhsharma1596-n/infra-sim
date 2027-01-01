// A working answer that earns all three stars. Show solution shows it.
import type { ComponentType } from '../../catalog/types.ts'
import type { Project } from '../../engine/project.ts'
import { streaming } from './index.ts'

export const solutionCode: Partial<Record<ComponentType, string>> = {
  'api-gateway': `async function handle(req, send, memory) {
  if (!req.token) return { status: 401, body: 'Please log in' }
  return await send('lb', req)
}
`,

  cdn: `async function handle(req, send, memory) {
  const saved = memory.get(req.path)
  if (saved) return { status: 200, body: saved }

  const file = await send('storage', { op: 'get', key: req.path })
  if (file.status === 200) memory.set(req.path, file.body)
  return file
}
`,

  'app-server': `async function handle(req, send, memory) {
  if (req.path === '/catalog') {
    const cached = await send('cache', { op: 'get', key: 'catalog' })
    if (cached.status === 200) return cached

    const stored = await send('db', { op: 'get', key: 'catalog' })
    // Only keep a good answer, or an error would be served for a minute.
    if (stored.status === 200) {
      await send('cache', { op: 'set', key: 'catalog', value: stored.body, ttlSeconds: 60 })
    }
    return stored
  }

  if (req.path === '/recommend') {
    const history = await send('db', { op: 'get', key: 'history:' + req.token })
    const picks = await send('ai', { op: 'recommend', history: history.body })
    if (picks.status === 200) return picks

    // The AI model is unavailable: fall back to what is popular.
    const popular = await send('db', { op: 'get', key: 'popular' })
    return { status: 200, body: popular.body }
  }

  return { status: 404, body: 'Not found' }
}
`,
}

export const solutionPython: Partial<Record<ComponentType, string>> = {
  'api-gateway': `async def handle(req, send, memory):
    if not req.get('token'):
        return {'status': 401, 'body': 'Please log in'}
    return await send('lb', req)
`,

  cdn: `async def handle(req, send, memory):
    saved = memory.get(req['path'])
    if saved:
        return {'status': 200, 'body': saved}

    file = await send('storage', {'op': 'get', 'key': req['path']})
    if file['status'] == 200:
        memory.set(req['path'], file['body'])
    return file
`,

  'app-server': `async def handle(req, send, memory):
    if req['path'] == '/catalog':
        cached = await send('cache', {'op': 'get', 'key': 'catalog'})
        if cached['status'] == 200:
            return cached

        stored = await send('db', {'op': 'get', 'key': 'catalog'})
        # Only keep a good answer, or an error would be served for a minute.
        if stored['status'] == 200:
            await send('cache', {'op': 'set', 'key': 'catalog', 'value': stored['body'], 'ttlSeconds': 60})
        return stored

    if req['path'] == '/recommend':
        history = await send('db', {'op': 'get', 'key': 'history:' + req['token']})
        picks = await send('ai', {'op': 'recommend', 'history': history['body']})
        if picks['status'] == 200:
            return picks

        # The AI model is unavailable: fall back to what is popular.
        popular = await send('db', {'op': 'get', 'key': 'popular'})
        return {'status': 200, 'body': popular['body']}

    return {'status': 404, 'body': 'Not found'}
`,
}

/** The settings the example changes: two zones with spare servers, a spare cache and private servers. */
const solutionSettings: Partial<Record<ComponentType, Record<string, unknown>>> = {
  'app-server': { instances: 4, zones: '2' },
  cache: { replicas: 1, zones: '2' },
  'virtual-network': { appSubnet: 'private', nat: 'per-zone', endpoints: true },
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
    ...streaming.createProject(),
    nodes: [
      node('users', 'users', 0, 0),
      node('gateway', 'api-gateway', 240, -90),
      node('cdn', 'cdn', 240, 90),
      node('lb', 'load-balancer', 480, -90),
      node('app', 'app-server', 720, -90),
      node('storage', 'object-storage', 480, 90),
      node('cache', 'cache', 960, -200),
      node('db', 'database', 960, -90),
      node('ai', 'ai-model', 960, 20),
      node('vpc', 'virtual-network', 720, 90),
    ],
    edges: [
      edge('users', 'gateway'),
      edge('users', 'cdn'),
      edge('gateway', 'lb'),
      edge('lb', 'app'),
      edge('cdn', 'storage'),
      edge('app', 'cache'),
      edge('app', 'db'),
      edge('app', 'ai'),
    ],
  }
}
