// The checkout as it is when the challenge starts. It works for one buyer at a
// time, and sells the same ticket twice when two come together.
import type { ComponentType } from '../../catalog/types.ts'

export const starterCode: Partial<Record<ComponentType, string>> = {
  'app-server': `async function handle(req, send, memory) {
  const key = 'show:' + req.show
  const found = await send('db', { op: 'get', key })
  if (found.status !== 200) return found
  if (req.path === '/left') return found

  // It worked well when we tried it, with one buyer at a time.
  const left = found.body.left
  if (left < 1) return { status: 409, body: 'Sold out' }
  await send('db', { op: 'put', key, value: { left: left - 1 } })
  await send('db', { op: 'put', key: 'ticket:' + req.show + ':' + req.token, value: true })
  return { status: 201 }
}
`,

  'api-gateway': `async function handle(req, send, memory) {
  return await send('lb', req)
}
`,
}

export const pythonStarterCode: Partial<Record<ComponentType, string>> = {
  'app-server': `async def handle(req, send, memory):
    key = 'show:' + req['show']
    found = await send('db', {'op': 'get', 'key': key})
    if found['status'] != 200:
        return found
    if req['path'] == '/left':
        return found

    # It worked well when we tried it, with one buyer at a time.
    left = found['body']['left']
    if left < 1:
        return {'status': 409, 'body': 'Sold out'}
    await send('db', {'op': 'put', 'key': key, 'value': {'left': left - 1}})
    ticket = 'ticket:' + req['show'] + ':' + req['token']
    await send('db', {'op': 'put', 'key': ticket, 'value': True})
    return {'status': 201}
`,

  'api-gateway': `async def handle(req, send, memory):
    return await send('lb', req)
`,
}
