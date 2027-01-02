// A worked answer: clicks go on Kafka and the user is answered at once. One
// server counts them and another tells sales, each at its own pace.
import type { ComponentType } from '../../catalog/types.ts'
import type { Project } from '../../engine/project.ts'
import { clicks } from './index.ts'

export const solutionCode: Record<string, string> = {
  app: `// The click is only put on the stream, so the user never waits for the counting.
// The user's name is the key: their clicks share a partition, and stay in order.
async function handle(req, send, memory) {
  if (req.path === '/click') {
    const sent = await send('stream', { key: req.token, value: { user: req.token, page: req.page } })
    return { status: sent.status, body: null }
  }
  if (req.path === '/count') return await send('db', { op: 'get', key: 'page:' + req.page })
  if (req.path === '/last') return await send('db', { op: 'get', key: 'last:' + req.token })
  return { status: 404, body: null }
}
`,

  app2: `// Counts the clicks. An event can be read twice, so each one is noted once it
// has been counted. Any failure is answered, and the event comes again.
async function handle(event, send, memory) {
  const note = 'seen:' + event.partition + ':' + event.offset
  const seen = await send('db', { op: 'get', key: note })
  if (seen.status === 200) return { status: 200, body: null }
  if (seen.status !== 404) return seen

  const { user, page } = event.value
  const last = await send('db', { op: 'put', key: 'last:' + user, value: { page } })
  if (last.status !== 200) return last
  const counted = await send('db', { op: 'add', key: 'page:' + page, field: 'clicks', amount: 1 })
  if (counted.status !== 200) return counted
  return await send('db', { op: 'put', key: note, value: true })
}
`,

  app3: `// Tells sales. It keeps its own place in the stream, so while email is down it
// waits here, and the counting goes on.
async function handle(event, send, memory) {
  const { user, page } = event.value
  if (page !== 'pricing') return { status: 200, body: null }
  const sent = await send('mail', { op: 'email', to: 'sales', text: user + ' opened pricing' })
  return { status: sent.status, body: null }
}
`,
}

export const solutionPython: Record<string, string> = {
  app: `# The click is only put on the stream, so the user never waits for the counting.
# The user's name is the key: their clicks share a partition, and stay in order.
async def handle(req, send, memory):
    if req['path'] == '/click':
        sent = await send('stream', {'key': req['token'], 'value': {'user': req['token'], 'page': req['page']}})
        return {'status': sent['status'], 'body': None}
    if req['path'] == '/count':
        return await send('db', {'op': 'get', 'key': 'page:' + req['page']})
    if req['path'] == '/last':
        return await send('db', {'op': 'get', 'key': 'last:' + req['token']})
    return {'status': 404, 'body': None}
`,

  app2: `# Counts the clicks. An event can be read twice, so each one is noted once it
# has been counted. Any failure is answered, and the event comes again.
async def handle(event, send, memory):
    note = 'seen:' + str(event['partition']) + ':' + str(event['offset'])
    seen = await send('db', {'op': 'get', 'key': note})
    if seen['status'] == 200:
        return {'status': 200, 'body': None}
    if seen['status'] != 404:
        return seen

    user = event['value']['user']
    page = event['value']['page']
    last = await send('db', {'op': 'put', 'key': 'last:' + user, 'value': {'page': page}})
    if last['status'] != 200:
        return last
    counted = await send('db', {'op': 'add', 'key': 'page:' + page, 'field': 'clicks', 'amount': 1})
    if counted['status'] != 200:
        return counted
    return await send('db', {'op': 'put', 'key': note, 'value': True})
`,

  app3: `# Tells sales. It keeps its own place in the stream, so while email is down it
# waits here, and the counting goes on.
async def handle(event, send, memory):
    if event['value']['page'] != 'pricing':
        return {'status': 200, 'body': None}
    text = event['value']['user'] + ' opened pricing'
    sent = await send('mail', {'op': 'email', 'to': 'sales', 'text': text})
    return {'status': sent['status'], 'body': None}
`,
}

const appServers = { instances: 2, zones: '2' }

const solutionSettings: Record<string, Record<string, unknown>> = {
  app: appServers,
  app2: appServers,
  app3: appServers,
  // Each click takes the counter about 50 ms, one at a time in a partition, so
  // 800 a second need 42 partitions or more.
  stream: { partitions: 60 },
  // Three writes a click: far more at the peak than on average, so it pays for
  // each one instead of holding capacity ready.
  db: { capacityMode: 'on-demand' },
}

export function referenceProject(): Project {
  const node = (id: string, type: ComponentType, x: number, y: number) => ({
    id,
    type,
    x,
    y,
    params: { aws: solutionSettings[id] ?? {}, azure: {} },
    ...(solutionCode[id] && { code: solutionCode[id], python: solutionPython[id] }),
  })
  const edge = (from: string, to: string) => ({ from, to })

  return {
    ...clicks.createProject(),
    nodes: [
      node('users', 'users', 0, 0),
      node('lb', 'load-balancer', 220, 0),
      node('app', 'app-server', 440, 0),
      node('stream', 'stream', 660, 0),
      node('app2', 'app-server', 880, -90),
      node('app3', 'app-server', 880, 90),
      node('db', 'database', 1100, -90),
      node('mail', 'email-sms', 1100, 90),
    ],
    edges: [
      edge('users', 'lb'),
      edge('lb', 'app'),
      edge('app', 'stream'),
      edge('app', 'db'),
      edge('stream', 'app2'),
      edge('stream', 'app3'),
      edge('app2', 'db'),
      edge('app3', 'mail'),
    ],
  }
}
