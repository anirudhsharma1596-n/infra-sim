// "Chatbot forgets": the starting code forgets, the worked answer passes, each
// easy way out fails the test that is there for it, and a long history costs more.
import { describe, expect, it } from 'vitest'
import { buildLoadInput, buildProfileJob } from '../../src/engine/load/job.ts'
import { runProfile } from '../../src/engine/load/profile.ts'
import { runLoad } from '../../src/engine/load/run.ts'
import { VirtualClock } from '../../src/engine/logic/clock.ts'
import { buildJob } from '../../src/engine/logic/job.ts'
import { judge } from '../../src/engine/logic/judge.ts'
import { runLogic } from '../../src/engine/logic/run.ts'
import type { Project } from '../../src/engine/project.ts'
import { lineOf, loadHandler } from '../../src/sandbox/compile.ts'
import { messageSchema } from '../../src/sandbox/messages.ts'
import { chatbot } from '../../src/scenarios/chatbot/index.ts'
import type { Visit } from '../../src/engine/load/types.ts'
import { referenceProject } from '../../src/scenarios/chatbot/solution.ts'

const host = () => ({
  clock: new VirtualClock(),
  nextTurn: () => new Promise<void>((resolve) => setImmediate(resolve)),
  load: loadHandler,
  lineOf,
})

const runs = (project: Project) => runLogic(buildJob(project, chatbot), host())

async function failed(project: Project) {
  const results = await runs(project)
  return chatbot.tests.flatMap((test, i) => (judge(test, results[i]!).passed ? [] : [test.id]))
}

/** The answer's design with other code in the app server. */
function withApp(code: string): Project {
  const project = referenceProject()
  return {
    ...project,
    nodes: project.nodes.map((node) => (node.id === 'app' ? { ...node, code } : node)),
  }
}

const keeping = (key: string, sent = 'messages') => `
async function handle(req, send, memory) {
  const key = ${key}
  const saved = await send('db', { op: 'get', key })
  const messages = saved.status === 200 ? saved.body : []
  messages.push({ role: 'user', content: req.message })
  const reply = await send('ai', { op: 'chat', messages: ${sent} })
  messages.push({ role: 'assistant', content: reply.body.answer })
  await send('db', { op: 'put', key, value: messages })
  return reply
}
`

const everything = keeping("'chat:' + req.token")
const oneChatForAll = keeping("'chat'")
const newestOnly = keeping("'chat:' + req.token", 'messages.slice(-6)')

const inMemory = `
async function handle(req, send, memory) {
  const messages = memory.get(req.token) || []
  messages.push({ role: 'user', content: req.message })
  const reply = await send('ai', { op: 'chat', messages })
  memory.set(req.token, messages)
  return reply
}
`

/** A variable outside the function is lost in a restart too. */
const inAVariable = `
const chats = {}
async function handle(req, send, memory) {
  const messages = (chats[req.token] ||= [])
  messages.push({ role: 'user', content: req.message })
  return await send('ai', { op: 'chat', messages })
}
`

describe('the chatbot', () => {
  it('starts wired up, with a bot that answers and forgets', async () => {
    const project = chatbot.createProject()

    expect(project.edges).toEqual([
      { from: 'users', to: 'gateway' },
      { from: 'gateway', to: 'app' },
      { from: 'app', to: 'ai' },
    ])
    expect(await failed(project)).toEqual(['remembers', 'restart', 'long-chat'])
  })

  it('passes every test with the worked answer', async () => {
    const results = await runs(referenceProject())

    expect(chatbot.tests.map((test, i) => judge(test, results[i]!).reason)).toEqual(
      chatbot.tests.map(() => null),
    )
  })

  it.each([
    ['keeping chats in memory', inMemory, ['restart', 'long-chat']],
    ['keeping chats in a variable', inAVariable, ['restart', 'long-chat']],
    ['one chat for everyone', oneChatForAll, ['someone-else', 'long-chat']],
    ['sending the whole chat', everything, ['long-chat']],
    ['sending the newest messages only', newestOnly, ['long-chat']],
  ])('is not enough: %s', async (_, code, ids) => {
    expect(await failed(withApp(code))).toEqual(ids)
  })

  it('records how much was sent to the model', async () => {
    const results = await runs(withApp(everything))
    const long = results[chatbot.tests.findIndex((test) => test.id === 'long-chat')]!
    const app = long.trace.calls[0]!.calls[0]!.calls[0]!
    const call = app.calls.find((item) => item.component === 'ai')!

    expect(call.tokens).toBeGreaterThan(800)
    // The sandbox's check of what comes back must not drop it.
    const checked = messageSchema.parse({ type: 'done', runs: results })
    expect(checked).toEqual({ type: 'done', runs: results })
  })
})

describe('the cost of a chat', () => {
  async function load(project: Project) {
    const profiles = await runProfile(buildProfileJob(project, chatbot), host())
    const checked = messageSchema.parse({ type: 'profiled', profiles })
    expect(checked).toEqual({ type: 'profiled', profiles })
    return runLoad(buildLoadInput(project, chatbot, profiles))
  }

  const sent = (result: Awaited<ReturnType<typeof load>>) =>
    result.cost!.lines.find((line) => line.what === 'Tokens sent')!.usd

  it('follows what the code sends', async () => {
    const all = await load(withApp(everything))
    const summed = await load(referenceProject())

    expect(all.tokens).toEqual([{ component: 'ai', perRequest: expect.any(Number) }])
    expect(all.tokens![0]!.perRequest).toBeGreaterThan(900)
    expect(summed.tokens![0]!.perRequest).toBeLessThan(400)
    expect(sent(all)).toBeGreaterThan(sent(summed) * 2)
  })

  it('is measured on a chat that has already had a turn', async () => {
    const result = await load(referenceProject())
    // The long chat was summed up on the turn before, so one call is left.
    const [profile] = await runProfile(buildProfileJob(referenceProject(), chatbot), host())
    const after = (visit: Visit): Visit[] => visit.stages.flat()
    const calls = after(after(after(after(profile!.variants[0]!.root)[0]!)[0]!)[0]!)

    expect(calls.filter((visit) => visit.component === 'ai')).toHaveLength(1)
    expect(result.errors).toEqual([])
  })

  it('meets its targets with the worked answer', async () => {
    const result = await load(referenceProject())

    expect(Object.values(result.summary.types).map((type) => type.meets)).toEqual([true])
  })
})
