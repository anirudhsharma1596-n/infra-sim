import type { ComponentType } from '../../catalog/types.ts'

export const starterCode: Partial<Record<ComponentType, string>> = {
  'api-gateway': `// Requests from Users arrive here, each with { token }, the user's name.
async function handle(req, send, memory) {
  return await send('app', req)
}
`,

  'app-server': `// The site's server. Requests, each with { token }:
//   { path: '/click', page: 'home' }   a click to count
//   { path: '/count', page: 'home' }   how often that page was clicked
//   { path: '/last' }                  the page this user clicked last
// The database starts with { clicks: 0 } under 'page:home', 'page:pricing'
// and 'page:docs'.
async function handle(req, send, memory) {
  if (req.path === '/count') {
    return await send('db', { op: 'get', key: 'page:' + req.page })
  }
  if (req.path === '/click') {
    // Counted while the user waits. With the database down, the click is lost.
    const counted = await send('db', { op: 'add', key: 'page:' + req.page, field: 'clicks', amount: 1 })
    return counted.status === 200 ? { status: 202, body: null } : counted
  }
  return { status: 404, body: 'Not built yet' }
}
`,
}

/** For a server that reads a stream. */
export const consumerCode = `// Events from Kafka arrive here one at a time, as
// { key, value, partition, offset }. value is what was sent, and partition and
// offset together name one event. Each box that reads the stream gets them all.
// Answer 2xx once the event is dealt with. Answer anything else, and you get it
// again later, before anything behind it in its partition.
// The same event can reach you twice.
async function handle(event, send, memory) {
  return { status: 200, body: null }
}
`

/** The same in Python. */
export const pythonStarterCode: Partial<Record<ComponentType, string>> = {
  'api-gateway': `# Requests from Users arrive here, each with req['token'], the user's name.
async def handle(req, send, memory):
    return await send('app', req)
`,

  'app-server': `# The site's server. Requests, each with 'token':
#   {'path': '/click', 'page': 'home'}   a click to count
#   {'path': '/count', 'page': 'home'}   how often that page was clicked
#   {'path': '/last'}                    the page this user clicked last
# The database starts with {'clicks': 0} under 'page:home', 'page:pricing'
# and 'page:docs'.
async def handle(req, send, memory):
    if req['path'] == '/count':
        return await send('db', {'op': 'get', 'key': 'page:' + req['page']})
    if req['path'] == '/click':
        # Counted while the user waits. With the database down, the click is lost.
        counted = await send('db', {'op': 'add', 'key': 'page:' + req['page'], 'field': 'clicks', 'amount': 1})
        return {'status': 202, 'body': None} if counted['status'] == 200 else counted
    return {'status': 404, 'body': 'Not built yet'}
`,
}

export const pythonConsumerCode = `# Events from Kafka arrive here one at a time, as a dict with 'key', 'value',
# 'partition' and 'offset'. event['value'] is what was sent, and partition and
# offset together name one event. Each box that reads the stream gets them all.
# Answer 2xx once the event is dealt with. Answer anything else, and you get it
# again later, before anything behind it in its partition.
# The same event can reach you twice.
async def handle(event, send, memory):
    return {'status': 200, 'body': None}
`
