// A worked answer: who is online and what was said are kept in the database,
// where every server finds them, and a message goes to everyone at once.
import type { Project } from '../../engine/project.ts'
import { livechat } from './index.ts'

export const solutionCode: Record<string, string> = {
  app: `// Nothing about who is connected is kept here: the next event may reach
// another server.
async function handle(req, send, memory) {
  const online = 'online:' + req.room
  const history = 'history:' + req.room

  if (req.path === '/connect' || req.path === '/disconnect') {
    const op = req.path === '/connect' ? 'addItem' : 'removeItem'
    const saved = await send('db', { op, key: online, item: req.connection })
    return { status: saved.status, body: null }
  }
  if (req.path === '/history') {
    const found = await send('db', { op: 'get', key: history })
    if (found.status !== 200 && found.status !== 404) return found
    return { status: 200, body: { messages: found.body ?? [] } }
  }

  // Kept first, so that whoever is away can still read it.
  const message = { from: req.token, text: req.text }
  const kept = await send('db', { op: 'addItem', key: history, item: message })
  if (kept.status !== 200) return { status: kept.status, body: null }
  const found = await send('db', { op: 'get', key: online })
  if (found.status !== 200 && found.status !== 404) return found

  // All at once: one after another, twenty people take twenty times as long.
  await Promise.all(
    (found.body ?? []).map(async (to) => {
      const sent = await send('socket', { to, data: message })
      // Gone without a goodbye: forget it.
      if (sent.status === 410) await send('db', { op: 'removeItem', key: online, item: to })
    }),
  )
  return { status: 200, body: null }
}
`,
}

export const solutionPython: Record<string, string> = {
  app: `import asyncio

# Nothing about who is connected is kept here: the next event may reach
# another server.
async def handle(req, send, memory):
    online = 'online:' + req['room']
    history = 'history:' + req['room']

    if req['path'] == '/connect' or req['path'] == '/disconnect':
        op = 'addItem' if req['path'] == '/connect' else 'removeItem'
        saved = await send('db', {'op': op, 'key': online, 'item': req['connection']})
        return {'status': saved['status'], 'body': None}
    if req['path'] == '/history':
        found = await send('db', {'op': 'get', 'key': history})
        if found['status'] != 200 and found['status'] != 404:
            return found
        return {'status': 200, 'body': {'messages': found['body'] or []}}

    # Kept first, so that whoever is away can still read it.
    message = {'from': req['token'], 'text': req['text']}
    kept = await send('db', {'op': 'addItem', 'key': history, 'item': message})
    if kept['status'] != 200:
        return {'status': kept['status'], 'body': None}
    found = await send('db', {'op': 'get', 'key': online})
    if found['status'] != 200 and found['status'] != 404:
        return found

    async def deliver(to):
        sent = await send('socket', {'to': to, 'data': message})
        # Gone without a goodbye: forget it.
        if sent['status'] == 410:
            await send('db', {'op': 'removeItem', 'key': online, 'item': to})

    # All at once: one after another, twenty people take twenty times as long.
    await asyncio.gather(*[deliver(to) for to in found['body'] or []])
    return {'status': 200, 'body': None}
`,
}

const solutionSettings: Record<string, Record<string, unknown>> = {
  app: { instances: 2, zones: '2' },
}

export function referenceProject(): Project {
  const set = livechat.createProject()
  return {
    ...set,
    nodes: set.nodes.map((node) => ({
      ...node,
      params: { aws: solutionSettings[node.id] ?? {}, azure: {} },
      ...(solutionCode[node.id] && {
        code: solutionCode[node.id],
        python: solutionPython[node.id],
      }),
    })),
  }
}
