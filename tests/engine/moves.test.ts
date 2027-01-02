// The moves of a request: what was sent from one component to another and what
// came back, in the order it happened. The Trace tab lists them.
import { describe, expect, it } from 'vitest'
import { addNode, connect, setRules } from '../../src/engine/design.ts'
import { VirtualClock } from '../../src/engine/logic/clock.ts'
import { buildJob } from '../../src/engine/logic/job.ts'
import { MAX_DATA } from '../../src/engine/logic/moves.ts'
import { runLogic } from '../../src/engine/logic/run.ts'
import type { Move } from '../../src/engine/logic/types.ts'
import type { Project } from '../../src/engine/project.ts'
import { lineOf, loadHandler } from '../../src/sandbox/compile.ts'
import { approvalExample } from '../../src/scenarios/blank/approvalExample.ts'
import { createBlankProject } from '../../src/scenarios/blank/index.ts'
import { scenarioOf } from '../../src/scenarios/index.ts'

const host = () => ({
  clock: new VirtualClock(),
  nextTurn: () => new Promise<void>((resolve) => setImmediate(resolve)),
  load: loadHandler,
  lineOf,
})

const run = async (project: Project) =>
  (await runLogic(buildJob(project, scenarioOf(project)), host()))[0]!

const nodeOf = (project: Project, id: string) => project.nodes.find((node) => node.id === id)!

const line = ({ kind, from, to, status, data }: Move) => {
  if (kind === 'person') return `a person says ${data} to ${from} → ${to}`
  return kind === 'send' ? `${from} → ${to}` : `${from} answers ${to} ${status}`
}

const after = (move: Move) => !!move.after

/** Users → gateway → server (app) → queue → worker (app2). */
function queued(gateway: string, server: string, worker: string): Project {
  let project = createBlankProject()
  for (const type of ['api-gateway', 'app-server', 'queue', 'app-server'] as const) {
    project = addNode(project, type, { x: 200 * project.nodes.length, y: 0 }).project
  }
  for (const [from, to] of [
    ['users', 'gateway'],
    ['gateway', 'app'],
    ['app', 'queue'],
    ['queue', 'app2'],
  ] as const) {
    const joined = connect(project, from, to)
    if (!joined.ok) throw new Error(joined.reason)
    project = joined.project
  }
  nodeOf(project, 'gateway').code = gateway
  nodeOf(project, 'app').code = server
  nodeOf(project, 'app2').code = worker
  return project
}

const passOn = `async function handle(req, send) {
  return await send('app', req)
}`
const enqueue = `async function handle(req, send) {
  await send('queue', { order: req.id })
  return { status: 202, body: 'ok' }
}`
const work = `async function handle(req) {
  const order = req.order
  req.order = 'changed'
  return { status: 200, body: { done: order } }
}`

describe('the moves of a request', () => {
  it('are in the order things happened, there and back', async () => {
    const { moves } = await run(approvalExample())

    expect(moves!.map(line)).toEqual([
      'users → gateway',
      'gateway → loop',
      'loop → order-lookup',
      'order-lookup answers loop 503',
      'loop → order-lookup',
      'order-lookup → db',
      'db answers order-lookup 200',
      'order-lookup answers loop 200',
      // Nothing else is going on, so the user is told to wait.
      'gateway answers users 202',
      'a person says yes to loop → refund',
      'loop → refund',
      'refund → db',
      'db answers refund 200',
      'refund answers loop 200',
      'loop → ai',
      'ai answers loop 200',
      'loop answers gateway 200',
      'gateway answers users 200',
    ])
    expect(moves!.map(after).indexOf(true)).toBe(9)
    expect(moves!.slice(9).every(after)).toBe(true)
  })

  it('hold what crossed, as text', async () => {
    const { moves } = await run(approvalExample())
    const first = (from: string, to: string) => {
      const move = moves!.find((m) => m.kind !== 'person' && m.from === from && m.to === to)!
      return JSON.parse(move.data) as unknown
    }

    expect(first('users', 'gateway')).toMatchObject({ path: '/refund', id: '7' })
    expect(first('order-lookup', 'db')).toEqual({ op: 'get', key: 'order:7' })
    expect(first('db', 'order-lookup')).toEqual({ id: 7, total: 40 })
    // The refund is given what the lookup gave back.
    expect(first('loop', 'refund')).toEqual(
      JSON.parse(moves!.findLast((move) => move.from === 'order-lookup')!.data),
    )
  })

  it('put each answer with the message it answers', async () => {
    const { moves } = await run(approvalExample())
    const answers = moves!.filter((move) => move.kind === 'answer' && move.call !== undefined)

    for (const answer of answers) {
      const sent = moves!.find((move) => move.kind === 'send' && move.call === answer.call)!
      expect([sent.from, sent.to]).toEqual([answer.to, answer.from])
    }
    // Only the user being told to wait answers no message of its own.
    expect(moves!.filter((move) => move.kind === 'answer' && move.call === undefined)).toEqual([
      expect.objectContaining({ to: 'users', status: 202 }),
    ])
  })

  it('say when a person said no, and send nothing to the box', async () => {
    const project = setRules(approvalExample(), 'refund', { approval: 'no' })
    const { moves } = await run(project)

    expect(moves!.map(line)).toContain('a person says no to loop → refund')
    expect(moves!.map(line)).not.toContain('loop → refund')
    expect(moves!.map(line)).not.toContain('refund answers loop 403')
  })

  it('go on past the answer to the user, for what a queue hands on', async () => {
    const { moves } = await run(queued(passOn, enqueue, work))

    expect(moves!.map(line)).toEqual([
      'users → gateway',
      'gateway → app',
      'app → queue',
      'queue answers app 202',
      'app answers gateway 202',
      'gateway answers users 202',
      'queue → app2',
      'app2 answers queue 200',
    ])
    expect(moves!.map(after)).toEqual([false, false, false, false, false, false, true, true])
    // What the worker did to the message afterwards doesn't change what was sent.
    expect(JSON.parse(moves![6]!.data)).toEqual(JSON.parse(moves![2]!.data))
    expect(moves![6]!.data).not.toContain('changed')
  })

  it('cut long data short', async () => {
    const long = `async function handle(req) {
  return { status: 200, body: 'x'.repeat(${MAX_DATA * 2}) }
}`
    const { moves } = await run(queued(passOn, long, work))
    const answer = moves!.find((move) => move.kind === 'answer' && move.from === 'app')!

    expect(answer.data).toHaveLength(MAX_DATA + 1)
    expect(answer.data.endsWith('…')).toBe(true)
  })

  it('say when each happened', async () => {
    const { moves, timeMs } = await run(queued(passOn, enqueue, work))
    const times = moves!.map((move) => move.atMs)

    expect(times[0]).toBe(0)
    expect(times).toEqual([...times].sort((a, b) => a - b))
    expect(moves![5]!.atMs).toBe(timeMs)
  })
})
