// Requests that arrive at the same moment, and writes that only happen if
// nothing has changed.
import { describe, expect, it } from 'vitest'
import { sideOf } from '../../src/catalog/types.ts'
import { VirtualClock } from '../../src/engine/logic/clock.ts'
import { describeAnswers } from '../../src/engine/logic/path.ts'
import { runLogic } from '../../src/engine/logic/run.ts'
import type { LogicJob, LogicRequest, RequestRun } from '../../src/engine/logic/types.ts'
import { lineOf, loadHandler } from '../../src/sandbox/compile.ts'
import { messageSchema } from '../../src/sandbox/messages.ts'

const run = (job: LogicJob) =>
  runLogic(job, {
    clock: new VirtualClock(),
    nextTurn: () => new Promise<void>((resolve) => setImmediate(resolve)),
    load: loadHandler,
    lineOf,
  })

const job = (
  code: string,
  requests: LogicRequest[],
  database: Record<string, unknown> = {},
): LogicJob => ({
  kind: 'tests',
  seed: 1,
  design: {
    nodes: [
      { id: 'users', type: 'users', code: '' },
      { id: 'app', type: 'app-server', code },
      { id: 'db', type: 'database', code: '' },
      { id: 'queue', type: 'queue', code: '' },
      {
        id: 'worker',
        type: 'app-server',
        code: `async function handle(req, send) {
  await send('db', { op: 'put', key: 'done:' + req.who, value: true })
  return { status: 200 }
}`,
      },
    ],
    edges: [
      { from: 'users', to: 'app' },
      { from: 'app', to: 'db' },
      { from: 'app', to: 'queue' },
      { from: 'queue', to: 'worker' },
      { from: 'worker', to: 'db' },
    ],
  },
  requests,
  data: { database, storage: {}, recommendations: null },
})

type Asked = LogicRequest['request']
const ask = (who = 'ann', extra: Record<string, unknown> = {}): Asked => ({
  path: '/',
  who,
  ...extra,
})
const one = (request: Asked): LogicRequest => ({ request, entry: ['app-server'] })
const together = (first: Asked, ...rest: Asked[]): LogicRequest => ({
  ...one(first),
  together: rest,
})
const all = (result: RequestRun) => [result, ...(result.others ?? [])]
const statuses = (result: RequestRun) => all(result).map((item) => item.response?.status)
const bodies = (result: RequestRun) => all(result).map((item) => item.response?.body)

/** Takes one from the count, without a care for anyone else doing the same. */
const careless = `async function handle(req, send) {
  const read = await send('db', { op: 'get', key: 'left' })
  await send('db', { op: 'put', key: 'left', value: read.body - 1 })
  return { status: 200, body: read.body }
}`

describe('requests that arrive together', () => {
  it('all read before any of them has written', async () => {
    const [rush, after] = await run(
      job(careless, [together(ask('ann'), ask('ben')), one(ask())], { left: 5 }),
    )

    expect(bodies(rush!)).toEqual([5, 5])
    // One of the two takes has been lost.
    expect(after!.response?.body).toBe(4)
  })

  it('are each handled by a server of their own', async () => {
    const code = `let seen = 0
async function handle(req, send, memory) {
  const held = memory.get('held')
  memory.set('held', true)
  await send('db', { op: 'get', key: 'x' })
  return { status: 200, body: [++seen, !!held] }
}`

    const [first, rush, last] = await run(
      job(code, [one(ask()), together(ask(), ask(), ask()), one(ask())]),
    )

    expect(first!.response?.body).toEqual([1, false])
    expect(bodies(rush!)).toEqual([
      [1, false],
      [1, false],
      [1, false],
    ])
    // The server that answers one at a time carries on as it was.
    expect(last!.response?.body).toEqual([2, true])
  })

  it('answer in the order they were asked', async () => {
    const code = `async function handle(req) {
  return { status: 200, body: req.who }
}`

    const [rush] = await run(job(code, [together(ask('ann'), ask('ben'), ask('cal'))]))

    expect(bodies(rush!)).toEqual(['ann', 'ben', 'cal'])
  })

  it('have what they left on a queue handled too', async () => {
    const code = `async function handle(req, send) {
  await send('queue', { who: req.who })
  return { status: 202 }
}`

    const [rush] = await run(job(code, [together(ask('ann'), ask('ben'))]))

    for (const item of all(rush!)) {
      const queued = item.trace.calls[0]!.calls[0]!
      expect(queued.calls.map((call) => call.component)).toEqual(['worker'])
    }
  })

  it('report the first mistake any of them met', async () => {
    const code = `async function handle(req) {
  if (req.who === 'ben') missing()
  return { status: 200 }
}`

    const [rush] = await run(job(code, [together(ask('ann'), ask('ben'))]))

    expect(statuses(rush!)).toEqual([200, 500])
    expect(rush!.error).toMatchObject({ component: 'app', line: 2 })
  })

  it('say so when one is never answered', async () => {
    const code = `async function handle(req) {
  if (req.who === 'ben') await new Promise(() => {})
  return { status: 200 }
}`

    const [rush] = await run(job(code, [together(ask('ann'), ask('ben'))]))

    expect(statuses(rush!)).toEqual([200, undefined])
    expect(rush!.error?.message).toContain('never answered')
  })

  it('can be summed up by what they answered', async () => {
    const code = `async function handle(req) {
  return { status: req.who === 'ann' ? 201 : 409 }
}`

    const [rush] = await run(job(code, [together(ask('ben'), ask('ann'), ask('cal'))]))

    expect(describeAnswers(all(rush!))).toBe('1 answered 201, 2 answered 409')
  })

  it('come out the same every time', async () => {
    const again = () => run(job(careless, [together(ask('ann'), ask('ben'))], { left: 5 }))

    expect(await again()).toEqual(await again())
  })

  it('come back whole from the sandbox', async () => {
    const runs = await run(job(careless, [together(ask('ann'), ask('ben'))], { left: 5 }))

    expect(messageSchema.parse({ type: 'done', runs })).toEqual({ type: 'done', runs })
  })
})

/** Passes the request's message to the database, and answers what it said. */
const passOn = `async function handle(req, send) {
  return await send('db', req.message)
}`

async function replies(messages: unknown[], database: Record<string, unknown> = {}) {
  const requests = messages.map((message) => one(ask('ann', { message })))
  const runs = await run(job(passOn, requests, database))
  return runs.map((item) => item.response!)
}

describe('writing only if nothing has changed', () => {
  const take = (from: number) => ({
    op: 'put',
    key: 'show',
    value: { left: from - 1 },
    onlyIf: { left: from },
  })

  it('writes while the fields named are still the same', async () => {
    const [first, second, read] = await replies([take(3), take(3), { op: 'get', key: 'show' }], {
      show: { left: 3, name: 'Jazz' },
    })

    expect([first!.status, second!.status]).toEqual([200, 409])
    expect(read!.body).toEqual({ left: 2 })
  })

  it('writes only what is missing, when asked to', async () => {
    const put = { op: 'put', key: 'lock', value: 'ann', onlyIf: 'missing' }
    const [first, second, read] = await replies([
      put,
      { ...put, value: 'ben' },
      { op: 'get', key: 'lock' },
    ])

    expect([first!.status, second!.status]).toEqual([200, 409])
    expect(read!.body).toBe('ann')
  })

  it('refuses when there is nothing to compare with', async () => {
    const [reply] = await replies([take(3)])

    expect(reply!.status).toBe(409)
  })

  it('says what onlyIf may be', async () => {
    const [reply] = await replies([{ op: 'put', key: 'show', value: 1, onlyIf: 'absent' }])

    expect(reply!.status).toBe(400)
    expect(reply!.body).toContain('onlyIf')
  })

  const sell = { op: 'add', key: 'show', field: 'left', amount: -1, min: 0 }

  it('can do a sum in one step, and says what it came to', async () => {
    const [reply] = await replies([sell], { show: { left: 3, name: 'Jazz' } })

    expect(reply).toEqual({ status: 200, body: { left: 2, name: 'Jazz' } })
  })

  it('will not let the sum go below the least allowed', async () => {
    const [reply, read] = await replies([sell, { op: 'get', key: 'show' }], { show: { left: 0 } })

    expect(reply!.status).toBe(409)
    expect(read!.body).toEqual({ left: 0 })
  })

  it('says when there is nothing to add to', async () => {
    const [none, text] = await replies([sell, { ...sell, key: 'other' }], {
      other: { left: 'few' },
    })

    expect(none!.status).toBe(404)
    expect(text!.status).toBe(400)
  })

  it('sells the last one once, however many ask at once', async () => {
    const code = `async function handle(req, send) {
  const taken = await send('db', { op: 'add', key: 'show', field: 'left', amount: -1, min: 0 })
  return { status: taken.status === 200 ? 201 : taken.status }
}`
    const many = Array.from({ length: 20 }, (_, i) => ask(`user${i}`))

    const [rush] = await run(job(code, [together(many[0]!, ...many.slice(1))], { show: { left: 5 } }))

    expect(describeAnswers(all(rush!))).toBe('5 answered 201, 15 answered 409')
  })

  it('deletes, so that a lock can be let go', async () => {
    const lock = { op: 'put', key: 'lock', value: 1, onlyIf: 'missing' }
    const drop = { op: 'delete', key: 'lock' }
    const codes = await replies([lock, drop, { op: 'get', key: 'lock' }, lock])

    expect(codes.map((reply) => reply.status)).toEqual([200, 200, 404, 200])
  })

  it('counts deleting and adding as writes', () => {
    expect(sideOf('database', 'delete')).toBe('write')
    expect(sideOf('database', 'add')).toBe('write')
    expect(sideOf('database', 'get')).toBe('read')
  })

  it('lets exactly one of many have the last one', async () => {
    const code = `async function handle(req, send) {
  const read = await send('db', { op: 'get', key: 'show' })
  if (read.body.left === 0) return { status: 409 }
  const taken = await send('db', {
    op: 'put',
    key: 'show',
    value: { left: read.body.left - 1 },
    onlyIf: read.body,
  })
  return { status: taken.status === 200 ? 201 : 409 }
}`
    const many = Array.from({ length: 20 }, (_, i) => ask(`user${i}`))

    const [rush] = await run(job(code, [together(many[0]!, ...many.slice(1))], { show: { left: 1 } }))

    expect(statuses(rush!).filter((status) => status === 201)).toHaveLength(1)
  })
})
