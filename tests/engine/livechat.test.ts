// "Live chat": the starting code only works on one server, each usual mistake
// fails its own test, and sending one by one is too slow.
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
import { livechat } from '../../src/scenarios/livechat/index.ts'
import { referenceProject, solutionCode } from '../../src/scenarios/livechat/solution.ts'

const host = () => ({
  clock: new VirtualClock(),
  nextTurn: () => new Promise<void>((resolve) => setImmediate(resolve)),
  load: loadHandler,
  lineOf,
})

async function failed(project: Project) {
  const runs = await runLogic(buildJob(project, livechat), host())
  return livechat.tests.flatMap((test, i) => (judge(test, runs[i]!).passed ? [] : [test.id]))
}

async function load(project: Project) {
  const profiles = await runProfile(buildProfileJob(project, livechat), host())
  return runLoad(buildLoadInput(project, livechat, profiles))
}

/** The worked answer with one part of its code written another way. */
function changed(from: string, to: string): Project {
  expect(solutionCode.app).toContain(from)
  const project = referenceProject()
  return {
    ...project,
    nodes: project.nodes.map((node) =>
      node.id === 'app' ? { ...node, code: solutionCode.app!.replace(from, to) } : node,
    ),
  }
}

const joining = `    const op = req.path === '/connect' ? 'addItem' : 'removeItem'
    const saved = await send('db', { op, key: online, item: req.connection })`

const atOnce = solutionCode.app!.slice(
  solutionCode.app!.indexOf('  // All at once'),
  solutionCode.app!.lastIndexOf('  return { status: 200, body: null }'),
)

describe('the starting code', () => {
  it('works for two people on one server, and nothing more', async () => {
    expect(await failed(livechat.createProject())).toEqual(
      livechat.tests.map((test) => test.id).filter((id) => id !== 'arrives'),
    )
  })
})

describe('the worked answer', () => {
  it('passes every test', async () => {
    expect(await failed(referenceProject())).toEqual([])
  })

  it('reaches a room of twenty in time', async () => {
    const result = await load(referenceProject())

    expect(result.errors).toEqual([])
    expect(result.summary.types.send!.meets).toBe(true)
    // Each message goes in once and out to all twenty.
    const arriving = result.ticks.at(-1)!.nodes.socket!.arrivals
    expect(arriving).toBeCloseTo(200 + 200 * 0.9 * 20, -1)
  })
})

describe('the usual mistakes', () => {
  it('reading the list and putting it back loses someone who joins at once', async () => {
    const careless = `    const had = await send('db', { op: 'get', key: online })
    const others = (had.body ?? []).filter((item) => item !== req.connection)
    const value = req.path === '/connect' ? [...others, req.connection] : others
    const saved = await send('db', { op: 'put', key: online, value })`

    expect(await failed(changed(joining, careless))).toEqual(['together'])
  })

  it('one connection for each person leaves their other device out', async () => {
    // A list for each person's name, emptied when they connect again.
    const onlyOne = `    if (req.path === '/connect') {
      const had = await send('db', { op: 'get', key: 'conn:' + req.token })
      if (had.status === 200) await send('db', { op: 'removeItem', key: online, item: had.body })
      await send('db', { op: 'put', key: 'conn:' + req.token, value: req.connection })
    }
${joining}`

    expect(await failed(changed(joining, onlyOne))).toEqual(['devices'])
  })

  it('never forgetting a dead connection keeps sending to it', async () => {
    const forgets = `if (sent.status === 410) await send('db', { op: 'removeItem', key: online, item: to })`

    expect(await failed(changed(forgets, ''))).toEqual(['dead'])
  })

  it('one list for everyone sends to other rooms', async () => {
    expect(await failed(changed(`'online:' + req.room`, `'online'`))).toEqual(['rooms'])
  })

  it('sending without keeping leaves nothing to catch up on', async () => {
    const keeps = `const kept = await send('db', { op: 'addItem', key: history, item: message })`

    expect(await failed(changed(keeps, 'const kept = { status: 200 }'))).toEqual(['missed'])
  })

  it('sending one after another is too slow', async () => {
    const inTurn = `  for (const to of found.body ?? []) {
    const sent = await send('socket', { to, data: message })
    if (sent.status === 410) await send('db', { op: 'removeItem', key: online, item: to })
  }
`
    const project = changed(atOnce, inTurn)

    expect(await failed(project)).toEqual([])
    const result = await load(project)
    expect(result.summary.types.send!.meets).toBe(false)
    expect(result.summary.types.send!.p99Ms).toBeGreaterThan(100)
  })
})

describe('another way to do it', () => {
  it('can answer first, and send from behind a queue', async () => {
    const sends = "  const found = await send('db', { op: 'get', key: online })"
    const front = `${solutionCode.app!.slice(0, solutionCode.app!.indexOf(sends))}
  const queued = await send('queue', { room: req.room, message })
  return { status: queued.status === 202 ? 200 : queued.status, body: null }
}
`
    const sender = `async function handle(job, send) {
  const online = 'online:' + job.room
  const found = await send('db', { op: 'get', key: online })
  if (found.status !== 200 && found.status !== 404) return found
  await Promise.all(
    (found.body ?? []).map(async (to) => {
      const sent = await send('socket', { to, data: job.message })
      if (sent.status === 410) await send('db', { op: 'removeItem', key: online, item: to })
    }),
  )
  return { status: 200, body: null }
}
`
    const project = referenceProject()
    const app = project.nodes.find((node) => node.id === 'app')!
    const queued: Project = {
      ...project,
      nodes: [
        ...project.nodes.map((node) => (node === app ? { ...node, code: front } : node)),
        { ...app, id: 'queue', type: 'queue', code: undefined, params: { aws: {}, azure: {} } },
        { ...app, id: 'app2', code: sender },
      ],
      edges: [
        ...project.edges.filter((edge) => !(edge.from === 'app' && edge.to === 'socket')),
        { from: 'app', to: 'queue' },
        { from: 'queue', to: 'app2' },
        { from: 'app2', to: 'socket' },
        { from: 'app2', to: 'db' },
      ],
    }

    expect(await failed(queued)).toEqual([])
    const result = await load(queued)
    expect(result.summary.types.send!.meets).toBe(true)
    expect(result.queues[0]!.left).toBe(0)
  })
})
