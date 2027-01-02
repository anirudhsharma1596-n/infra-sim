// "Tickets oversold": the starting code sells a ticket twice, the usual half
// fixes still fail, and each real fix passes.
import { describe, expect, it } from 'vitest'
import { VirtualClock } from '../../src/engine/logic/clock.ts'
import { buildJob } from '../../src/engine/logic/job.ts'
import { judge } from '../../src/engine/logic/judge.ts'
import { runLogic } from '../../src/engine/logic/run.ts'
import type { Project } from '../../src/engine/project.ts'
import { lineOf, loadHandler } from '../../src/sandbox/compile.ts'
import { tickets } from '../../src/scenarios/tickets/index.ts'
import { referenceProject } from '../../src/scenarios/tickets/solution.ts'

async function failed(project: Project) {
  const runs = await runLogic(buildJob(project, tickets), {
    clock: new VirtualClock(),
    nextTurn: () => new Promise<void>((resolve) => setImmediate(resolve)),
    load: loadHandler,
    lineOf,
  })
  return tickets.tests.flatMap((test, i) => (judge(test, runs[i]!).passed ? [] : [test.id]))
}

/** The worked answer with another checkout on its app server. */
const withCheckout = (checkout: string): Project => ({
  ...referenceProject(),
  nodes: referenceProject().nodes.map((node) =>
    node.id === 'app'
      ? {
          ...node,
          code: `const ticketOf = (req) => 'ticket:' + req.show + ':' + req.token
async function handle(req, send, memory) {
  const key = 'show:' + req.show
  if (req.path === '/left') return await send('db', { op: 'get', key })
${checkout}
}`,
        }
      : node,
  ),
})

const keep = `await send('db', { op: 'put', key: ticketOf(req), value: true })
  return { status: 201 }`

/** Reads the count, and writes one less only if nobody else has got there. */
const compare = `const found = await send('db', { op: 'get', key })
    const left = found.body.left
    if (left < 1) return { status: 409 }
    const taken = await send('db', { op: 'put', key, value: { left: left - 1 }, onlyIf: { left } })`

describe('the starting code', () => {
  it('sells more tickets than there are', async () => {
    expect(await failed(tickets.createProject())).toEqual(['last', 'rush', 'count'])
  })
})

describe('the worked answer', () => {
  it('passes every test', async () => {
    expect(await failed(referenceProject())).toEqual([])
  })
})

describe('other ways to write the checkout', () => {
  it('a lock in one server’s memory doesn’t stop the others', async () => {
    const project = withCheckout(`  while (memory.get('busy')) {}
  memory.set('busy', true)
  const found = await send('db', { op: 'get', key })
  if (found.body.left < 1) return { status: 409 }
  await send('db', { op: 'put', key, value: { left: found.body.left - 1 } })
  memory.delete('busy')
  ${keep}`)

    expect(await failed(project)).toEqual(['last', 'rush', 'count'])
  })

  it('without trying again, people are turned away while tickets are left', async () => {
    const project = withCheckout(`  ${compare}
  if (taken.status !== 200) return { status: 409 }
  ${keep}`)

    expect(await failed(project)).toEqual(['plenty', 'rush', 'count'])
  })

  it('trying again after a clash passes', async () => {
    const project = withCheckout(`  for (;;) {
    ${compare}
    if (taken.status === 409) continue
    if (taken.status !== 200) return taken
    ${keep}
  }`)

    expect(await failed(project)).toEqual([])
  })

  it('a lock kept in the database passes', async () => {
    const project = withCheckout(`  const lock = 'lock:' + req.show
  let held
  do held = await send('db', { op: 'put', key: lock, value: 1, onlyIf: 'missing' })
  while (held.status === 409)
  const found = await send('db', { op: 'get', key })
  const left = found.body.left
  if (left > 0) await send('db', { op: 'put', key, value: { left: left - 1 } })
  await send('db', { op: 'delete', key: lock })
  if (left < 1) return { status: 409 }
  ${keep}`)

    expect(await failed(project)).toEqual([])
  })

  it('a ticket saved before one is taken is found out', async () => {
    const project = withCheckout(`  await send('db', { op: 'put', key: ticketOf(req), value: true })
  const taken = await send('db', { op: 'add', key, field: 'left', amount: -1, min: 0 })
  return { status: taken.status === 200 ? 201 : 409 }`)

    expect(await failed(project)).toEqual(['last', 'sold-out', 'rush'])
  })
})
