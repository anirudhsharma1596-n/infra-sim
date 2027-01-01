// A working answer, used to check that the tests can all pass. The app itself
// doesn't show it.
import type { ComponentType } from '../../catalog/types.ts'
import type { Project } from '../../engine/project.ts'
import { chatbot } from './index.ts'

export const solutionCode: Partial<Record<ComponentType, string>> = {
  'api-gateway': `async function handle(req, send, memory) {
  return await send('app', req)
}
`,

  'app-server': `// Chats are kept under 'chat:<token>'. A long one has its old messages folded
// into a short summary, so each turn doesn't pay for everything ever said.
async function handle(req, send, memory) {
  const key = 'chat:' + req.token
  const saved = await send('db', { op: 'get', key })
  // Saving over a chat that couldn't be read would lose it.
  if (saved.status !== 200 && saved.status !== 404) return saved
  let messages = saved.status === 200 ? saved.body : []
  messages.push({ role: 'user', content: req.message })

  if (messages.length > 12) {
    const old = messages.slice(0, -6)
    const made = await send('ai', {
      op: 'chat',
      messages: [...old, { role: 'user', content: 'Summarise this chat.' }],
    })
    if (made.status !== 200) return made
    messages = [{ role: 'system', content: made.body.answer }, ...messages.slice(-6)]
  }

  const reply = await send('ai', { op: 'chat', messages })
  if (reply.status !== 200) return reply

  messages.push({ role: 'assistant', content: reply.body.answer })
  await send('db', { op: 'put', key, value: messages })
  return reply
}
`,
}

export const solutionPython: Partial<Record<ComponentType, string>> = {
  'api-gateway': `async def handle(req, send, memory):
    return await send('app', req)
`,

  'app-server': `# Chats are kept under 'chat:<token>'. A long one has its old messages folded
# into a short summary, so each turn doesn't pay for everything ever said.
async def handle(req, send, memory):
    key = 'chat:' + req['token']
    saved = await send('db', {'op': 'get', 'key': key})
    # Saving over a chat that couldn't be read would lose it.
    if saved['status'] not in (200, 404):
        return saved
    messages = saved['body'] if saved['status'] == 200 else []
    messages.append({'role': 'user', 'content': req['message']})

    if len(messages) > 12:
        old = messages[:-6]
        old.append({'role': 'user', 'content': 'Summarise this chat.'})
        made = await send('ai', {'op': 'chat', 'messages': old})
        if made['status'] != 200:
            return made
        summary = {'role': 'system', 'content': made['body']['answer']}
        messages = [summary] + messages[-6:]

    reply = await send('ai', {'op': 'chat', 'messages': messages})
    if reply['status'] != 200:
        return reply

    messages.append({'role': 'assistant', 'content': reply['body']['answer']})
    await send('db', {'op': 'put', 'key': key, 'value': messages})
    return reply
`,
}

export function referenceProject(): Project {
  const project = chatbot.createProject()
  const database = { id: 'db', type: 'database' as const, x: 720, y: 90, params: { aws: {}, azure: {} } }
  const nodes = [...project.nodes, database].map((node) => ({
    ...node,
    ...(node.type === 'ai-model' && { y: -90 }),
    ...(solutionCode[node.type] && {
      code: solutionCode[node.type],
      python: solutionPython[node.type],
    }),
  }))

  return { ...project, nodes, edges: [...project.edges, { from: 'app', to: 'db' }] }
}
