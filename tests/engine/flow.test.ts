// The arrows shown inside an Agent Loop, and which arrows each move of a
// request travels along.
import { describe, expect, it } from 'vitest'
import { setCritic, setRules } from '../../src/engine/design.ts'
import { legsOf, loopArrows } from '../../src/engine/flow.ts'
import { VirtualClock } from '../../src/engine/logic/clock.ts'
import { buildJob } from '../../src/engine/logic/job.ts'
import { runLogic } from '../../src/engine/logic/run.ts'
import type { Project } from '../../src/engine/project.ts'
import { lineOf, loadHandler } from '../../src/sandbox/compile.ts'
import { approvalExample } from '../../src/scenarios/blank/approvalExample.ts'
import { criticExample } from '../../src/scenarios/blank/criticExample.ts'
import { dynamicExample } from '../../src/scenarios/blank/dynamicExample.ts'
import { loopExample } from '../../src/scenarios/blank/loopExample.ts'
import { supervisorExample } from '../../src/scenarios/blank/supervisorExample.ts'
import { scenarioOf } from '../../src/scenarios/index.ts'
import { solutions } from '../../src/scenarios/solutions.ts'

const host = () => ({
  clock: new VirtualClock(),
  nextTurn: () => new Promise<void>((resolve) => setImmediate(resolve)),
  load: loadHandler,
  lineOf,
})

const movesOf = async (project: Project, request = 0) =>
  (await runLogic(buildJob(project, scenarioOf(project)), host()))[request]!.moves!

const shown = (project: Project) =>
  loopArrows(project.nodes).map(({ kind, from, to }) => `${kind} ${from}>${to}`)

/** Each move in words, and the arrows its data travels. */
async function travelled(project: Project, request = 0) {
  const moves = await movesOf(project, request)
  const arrows = new Map(loopArrows(project.nodes).map((arrow) => [arrow.id, arrow]))
  const connections = new Set(project.edges.map(({ from, to }) => `${from}->${to}`))
  return legsOf(project.nodes, moves).map((legs, i) => {
    const { kind, from, to } = moves[i]!
    const way = legs.map(({ arrow, back }) => {
      const inside = arrows.get(arrow)
      // Every leg is an arrow that is there: one in a loop, or a connection.
      if (!inside) expect(connections).toContain(arrow)
      const name = inside ? `${inside.kind} ${inside.from}>${inside.to}` : arrow.replace('->', '>')
      return back ? `${name} backwards` : name
    })
    return `${kind} ${from}>${to}: ${way.join(' and ') || '-'}`
  })
}

describe('the arrows inside a loop', () => {
  it('go from the way in, step to step, and back', () => {
    expect(shown(approvalExample())).toEqual([
      'in loop>order-lookup',
      'on order-lookup>refund',
      'on refund>ai',
      'out ai>loop',
    ])
  })

  it('fan out to steps with the same number, and in again from each', () => {
    expect(shown(loopExample())).toEqual([
      'in loop>order-lookup',
      'on order-lookup>ai',
      'on ai>pdf-generator',
      'on ai>send-email',
      'out pdf-generator>loop',
      'out send-email>loop',
    ])
  })

  it('go from the model to each box it may pick', () => {
    expect(shown(dynamicExample())).toEqual([
      'in loop>customer-lookup',
      'on customer-lookup>ai',
      'pick ai>order-lookup',
      'pick ai>stock-check',
      'out ai>loop',
    ])
  })

  it('lead to the check, and from there to the start again', () => {
    expect(shown(criticExample())).toEqual([
      'in loop>order-lookup',
      'on order-lookup>ai',
      'on ai>ai2',
      'again ai2>order-lookup',
      'out ai2>loop',
    ])
  })

  it('include those of a loop in a loop, and a way out for a box that is handed over to', () => {
    const arrows = shown(supervisorExample())

    expect(arrows).toContain('pick ai>orders-team')
    expect(arrows).toContain('pick ai2>order-lookup')
    expect(arrows).toContain('out refunds-team>supervisor')
    expect(arrows).toContain('out ai>supervisor')
  })

  it('leave the connections of the design as they are', () => {
    const project = loopExample()
    const before = structuredClone(project.edges)
    loopArrows(project.nodes)
    expect(project.edges).toEqual(before)
  })
})

describe('where the data of a move travels', () => {
  it.each(Object.keys(solutions))('keeps to the connections of %s', async (id) => {
    const project = solutions[id]!()
    const connections = new Set(project.edges.map(({ from, to }) => `${from}->${to}`))
    const runs = await runLogic(buildJob(project, scenarioOf(project)), host())
    const ways = runs.flatMap((run) => legsOf(project.nodes, run.moves ?? []).flat())

    expect(ways.length).toBeGreaterThan(0)
    for (const { arrow } of ways) expect(connections).toContain(arrow)
  })

  it('is along the connections, and inside a loop from one step to the next', async () => {
    expect(await travelled(approvalExample())).toEqual([
      'send users>gateway: users>gateway',
      'send gateway>loop: gateway>loop',
      'send loop>order-lookup: in loop>order-lookup',
      // It failed and is tried again, so its answer goes nowhere yet.
      'answer order-lookup>loop: -',
      'send loop>order-lookup: in loop>order-lookup',
      'send order-lookup>db: order-lookup>db',
      'answer db>order-lookup: order-lookup>db backwards',
      // It waits at the box until the next step is given it.
      'answer order-lookup>loop: -',
      'answer gateway>users: users>gateway backwards',
      'person loop>refund: -',
      'send loop>refund: on order-lookup>refund',
      'send refund>db: refund>db',
      'answer db>refund: refund>db backwards',
      'answer refund>loop: -',
      'send loop>ai: on refund>ai',
      'answer ai>loop: out ai>loop',
      'answer loop>gateway: gateway>loop backwards',
      // The user already had an answer, so this one goes to nobody.
      'answer gateway>users: -',
    ])
  })

  it('is to a picked box and back, where a model picks', async () => {
    const way = await travelled(dynamicExample())
    const picks = way.filter((line) => line.includes('pick '))

    expect(way).toContain('send loop>customer-lookup: in loop>customer-lookup')
    expect(way).toContain('send loop>ai: on customer-lookup>ai')
    expect(picks[0]).toMatch(/^send loop>(\S+): pick ai>\1$/)
    expect(picks[1]).toMatch(/^answer (\S+)>loop: pick ai>\1 backwards$/)
    // Told what the box found, the model has it already, and answers in the end.
    expect(way.filter((line) => line.startsWith('send loop>ai:')).slice(1)).toContain(
      'send loop>ai: -',
    )
    expect(way.filter((line) => line.startsWith('answer ai>loop:')).at(-1)).toBe(
      'answer ai>loop: out ai>loop',
    )
    expect(way.filter((line) => line.startsWith('answer ai>loop:'))[0]).toBe('answer ai>loop: -')
  })

  it('is back to the start when the check says no, and out when it says yes', async () => {
    const way = await travelled(criticExample())
    const of = (box: string) => way.filter((line) => line.startsWith(`send loop>${box}:`))

    expect(of('order-lookup')).toEqual([
      'send loop>order-lookup: in loop>order-lookup',
      'send loop>order-lookup: again ai2>order-lookup',
      'send loop>order-lookup: again ai2>order-lookup',
    ])
    const checks = way.filter((line) => line.startsWith('answer ai2>loop:'))
    expect(checks).toEqual([
      'answer ai2>loop: -',
      'answer ai2>loop: -',
      'answer ai2>loop: out ai2>loop',
    ])
  })

  it('goes straight out from a box the user is handed over to', async () => {
    const project = supervisorExample()
    const asked = scenarioOf(project).tests.findIndex((test) => test.name.startsWith('refund'))
    const way = await travelled(project, asked)

    expect(way).toContain('answer refunds-team>supervisor: out refunds-team>supervisor')
  })

  it('leaves out a box a person said no to', async () => {
    const way = await travelled(setRules(approvalExample(), 'refund', { approval: 'no' }))

    expect(way.some((line) => line.startsWith('send loop>refund'))).toBe(false)
  })

  it('goes along a check chosen from the boxes of the loop too', async () => {
    const way = await travelled(setCritic(approvalExample(), 'loop', 'ai'))

    expect(way).toContain('send loop>ai: on refund>ai')
    expect(way).toContain('send loop>order-lookup: again ai>order-lookup')
  })
})
