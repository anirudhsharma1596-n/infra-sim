// A working answer that earns all three stars. Show solution shows it.
import type { ComponentType } from '../../catalog/types.ts'
import type { Project } from '../../engine/project.ts'
import { tickets } from './index.ts'

export const solutionCode: Partial<Record<ComponentType, string>> = {
  'app-server': `async function handle(req, send, memory) {
  const key = 'show:' + req.show

  if (req.path === '/left') {
    // Everyone asks this, over and over. A count a second old will do.
    const cached = await send('cache', { op: 'get', key })
    if (cached.status === 200) return cached
    const found = await send('db', { op: 'get', key })
    if (found.status === 200) {
      await send('cache', { op: 'set', key, value: found.body, ttlSeconds: 1 })
    }
    return found
  }

  // The database checks and takes the ticket in one step, so no two can get the
  // same one. It answers 409 when there is none left to take.
  const taken = await send('db', { op: 'add', key, field: 'left', amount: -1, min: 0 })
  if (taken.status !== 200) return taken

  const ticket = 'ticket:' + req.show + ':' + req.token
  const saved = await send('db', { op: 'put', key: ticket, value: true })
  return saved.status === 200 ? { status: 201 } : saved
}
`,
}

export const solutionPython: Partial<Record<ComponentType, string>> = {
  'app-server': `async def handle(req, send, memory):
    key = 'show:' + req['show']

    if req['path'] == '/left':
        # Everyone asks this, over and over. A count a second old will do.
        cached = await send('cache', {'op': 'get', 'key': key})
        if cached['status'] == 200:
            return cached
        found = await send('db', {'op': 'get', 'key': key})
        if found['status'] == 200:
            await send('cache', {'op': 'set', 'key': key, 'value': found['body'], 'ttlSeconds': 1})
        return found

    # The database checks and takes the ticket in one step, so no two can get the
    # same one. It answers 409 when there is none left to take.
    taken = await send('db', {'op': 'add', 'key': key, 'field': 'left', 'amount': -1, 'min': 0})
    if taken['status'] != 200:
        return taken

    ticket = 'ticket:' + req['show'] + ':' + req['token']
    saved = await send('db', {'op': 'put', 'key': ticket, 'value': True})
    return {'status': 201} if saved['status'] == 200 else saved
`,
}

const solutionSettings: Partial<Record<ComponentType, Record<string, unknown>>> = {
  'app-server': { instances: 4, zones: '2' },
  cache: { replicas: 1, zones: '2' },
  database: { wcu: 1500 },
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
    ...tickets.createProject(),
    nodes: [
      node('users', 'users', 0, 0),
      node('lb', 'load-balancer', 240, 0),
      node('app', 'app-server', 480, 0),
      node('cache', 'cache', 720, -70),
      node('db', 'database', 720, 70),
    ],
    edges: [
      edge('users', 'lb'),
      edge('lb', 'app'),
      edge('app', 'cache'),
      edge('app', 'db'),
    ],
  }
}
