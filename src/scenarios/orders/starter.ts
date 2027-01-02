import type { ComponentType } from '../../catalog/types.ts'

export const starterCode: Partial<Record<ComponentType, string>> = {
  'api-gateway': `// Requests from Users arrive here, each with { token }, the user's name.
async function handle(req, send, memory) {
  return await send('app', req)
}
`,

  'app-server': `// Checkout. Requests, each with { token }:
//   { path: '/order', item: 3 }   { path: '/status' } for the user's order
// Keep each order in the database under 'order:<token>'.
async function handle(req, send, memory) {
  if (req.path === '/status') {
    return await send('db', { op: 'get', key: 'order:' + req.token })
  }
  return { status: 404, body: 'Not built yet' }
}
`,
}

/** For an app server that is handed messages. */
export const consumerCode = `// Messages arrive here, as whatever was sent. Give each job a server of its own:
//   an email:  send('mail', { op: 'email', to: message.user, text: '...' })
//   a text:    send('mail', { op: 'sms', to: message.user, text: '...' })
//   warehouse: keep { status: 'packing' } under 'order:<token>'
// Answer 2xx once the work is done. Answer anything else, and a message from a
// queue is given out again later.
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

  'app-server': `# Checkout. Requests, each with 'token':
#   {'path': '/order', 'item': 3}   {'path': '/status'} for the user's order
# Keep each order in the database under 'order:<token>'.
async def handle(req, send, memory):
    if req['path'] == '/status':
        return await send('db', {'op': 'get', 'key': 'order:' + req['token']})
    return {'status': 404, 'body': 'Not built yet'}
`,
}

export const pythonConsumerCode = `# Messages arrive here, as whatever was sent. Give each job a server of its own:
#   an email:  send('mail', {'op': 'email', 'to': message['user'], 'text': '...'})
#   a text:    send('mail', {'op': 'sms', 'to': message['user'], 'text': '...'})
#   warehouse: keep {'status': 'packing'} under 'order:<token>'
# Answer 2xx once the work is done. Answer anything else, and a message from a
# queue is given out again later.
async def handle(message, send, memory):
    return {'status': 200, 'body': None}
`
