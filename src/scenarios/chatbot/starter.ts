import type { ComponentType } from '../../catalog/types.ts'

export const starterCode: Partial<Record<ComponentType, string>> = {
  'api-gateway': `// Requests from Users arrive here, each { path: '/chat', token, message }.
async function handle(req, send, memory) {
  return await send('app', req)
}
`,

  'app-server': `// The chatbot. \`token\` says who is writing, and \`message\` what they wrote.
// The model keeps nothing between requests: it knows only what you send it.
// Messages look like { role: 'user' or 'assistant', content }.
// A database holds chats as a list of them under 'chat:<token>'.
async function handle(req, send, memory) {
  return await send('ai', {
    op: 'chat',
    messages: [{ role: 'user', content: req.message }],
  })
}
`,
}

/** The same in Python. */
export const pythonStarterCode: Partial<Record<ComponentType, string>> = {
  'api-gateway': `# Requests from Users arrive here, each with 'path', 'token' and 'message'.
async def handle(req, send, memory):
    return await send('app', req)
`,

  'app-server': `# The chatbot. 'token' says who is writing, and 'message' what they wrote.
# The model keeps nothing between requests: it knows only what you send it.
# Messages look like {'role': 'user' or 'assistant', 'content': ...}.
# A database holds chats as a list of them under 'chat:<token>'.
async def handle(req, send, memory):
    return await send('ai', {
        'op': 'chat',
        'messages': [{'role': 'user', 'content': req['message']}],
    })
`,
}
