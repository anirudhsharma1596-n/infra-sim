import type { ComponentType } from '../../catalog/types.ts'

export const starterCode: Partial<Record<ComponentType, string>> = {
  'app-server': `// The chat's server. Everything arrives through the WebSocket:
//   { path: '/connect', token, room, connection }      someone opens the chat
//   { path: '/send', token, room, connection, text }   a message for the room
//   { path: '/history', token, room, connection }      answer { messages }
//   { path: '/disconnect', token, room, connection }   someone leaves
// token is the user's name, and connection names one open connection.
// send('socket', { to: connection, data }) sends to a user. It answers 410 when
// that connection is gone.
// A database keeps lists with { op: 'addItem', key, item } and
// { op: 'removeItem', key, item }, and { op: 'get', key } reads them.

// Who is connected to this server, by room.
const rooms = {}

async function handle(req, send, memory) {
  const online = (rooms[req.room] ??= new Set())

  if (req.path === '/connect') online.add(req.connection)
  if (req.path === '/disconnect') online.delete(req.connection)
  if (req.path === '/history') return { status: 200, body: { messages: [] } }
  if (req.path === '/send') {
    for (const to of online) {
      await send('socket', { to, data: { from: req.token, text: req.text } })
    }
  }
  return { status: 200, body: null }
}
`,
}

/** For a server that takes its work from a queue or a stream. */
export const consumerCode = `// Messages from the queue or the stream arrive here one at a time.
// send('socket', { to: connection, data }) sends to a user.
// Answer 2xx once the message is dealt with.
async function handle(message, send, memory) {
  return { status: 200, body: null }
}
`

/** The same in Python. */
export const pythonStarterCode: Partial<Record<ComponentType, string>> = {
  'app-server': `# The chat's server. Everything arrives through the WebSocket, with 'token'
# (the user's name), 'room' and 'connection', which names one open connection:
#   {'path': '/connect'}           someone opens the chat
#   {'path': '/send', 'text': ...}  a message for the room
#   {'path': '/history'}           answer {'messages': ...}
#   {'path': '/disconnect'}        someone leaves
# send('socket', {'to': connection, 'data': ...}) sends to a user. It answers 410
# when that connection is gone.
# A database keeps lists with {'op': 'addItem', 'key': ..., 'item': ...} and
# 'removeItem', and 'get' reads them.

# Who is connected to this server, by room.
rooms = {}

async def handle(req, send, memory):
    online = rooms.setdefault(req['room'], [])

    if req['path'] == '/connect':
        online.append(req['connection'])
    if req['path'] == '/disconnect' and req['connection'] in online:
        online.remove(req['connection'])
    if req['path'] == '/history':
        return {'status': 200, 'body': {'messages': []}}
    if req['path'] == '/send':
        for to in online:
            await send('socket', {'to': to, 'data': {'from': req['token'], 'text': req['text']}})
    return {'status': 200, 'body': None}
`,
}

export const pythonConsumerCode = `# Messages from the queue or the stream arrive here one at a time.
# send('socket', {'to': connection, 'data': ...}) sends to a user.
# Answer 2xx once the message is dealt with.
async def handle(message, send, memory):
    return {'status': 200, 'body': None}
`
