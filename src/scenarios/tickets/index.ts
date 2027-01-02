import type { Scenario } from '../../engine/logic/types.ts'
import { DEFAULT_AVERAGE_RPS, type Project, type ProjectNode } from '../../engine/project.ts'
import { data } from './data.ts'
import { load } from './load.ts'
import { pythonStarterCode, starterCode } from './starter.ts'
import { tests } from './tests.ts'

const box = (id: string, type: ProjectNode['type'], x: number) => ({
  id,
  type,
  x,
  y: 0,
  params: { aws: {}, azure: {} },
})

export const tickets: Scenario = {
  id: 'tickets',
  title: 'Tickets oversold',
  brief:
    'Tickets go on sale and everyone presses Buy at once. The checkout sells more tickets than there are seats. Fix it.',
  requestNotes: [
    'Each request has a `show` and a `token`, the fan’s name.',
    '`/buy` answers 201 when a ticket is theirs, saved under `ticket:<show>:<token>`, and 409 when the show is sold out.',
    '`/left` answers 200 with `{ left }`, the tickets still to be had.',
    'When several press Buy at once, each may reach a different server, so what one server keeps in memory can’t keep them apart.',
    'The load test doesn’t show buyers getting in each other’s way. In real life a lock makes them queue, and trying again piles up.',
  ],

  /** Wired up already: the learner's job is to stop it overselling. */
  createProject(): Project {
    return {
      version: 1,
      scenarioId: 'tickets',
      provider: 'aws',
      seed: 1,
      nodes: [
        box('users', 'users', 0),
        box('lb', 'load-balancer', 240),
        box('app', 'app-server', 480),
        box('db', 'database', 720),
      ],
      edges: [
        { from: 'users', to: 'lb' },
        { from: 'lb', to: 'app' },
        { from: 'app', to: 'db' },
      ],
      traffic: {
        rps: 3000,
        mix: { buy: 0.2, left: 0.8 },
        durationS: 60,
        pattern: 'steady',
        averageRps: DEFAULT_AVERAGE_RPS / 5,
      },
      failures: [],
      requests: [],
      records: '',
    }
  },

  tests,
  data,
  starterCode,
  python: { starterCode: pythonStarterCode },
  budgetUsd: 1_150,
  load,
  notes: {
    database: 'Each show is kept under show:<name> as { left }.',
    'load-balancer': 'It spreads the buyers over your servers.',
    cache: 'A count a second old is fine to show. It is not fine to sell from.',
  },
}
