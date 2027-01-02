import type { Scenario } from '../../engine/logic/types.ts'
import type { Project, ProjectNode } from '../../engine/project.ts'
import { data } from './data.ts'
import { load } from './load.ts'
import { pythonStarterCode, starterCode } from './starter.ts'
import { tests } from './tests.ts'

const box = (
  id: string,
  type: ProjectNode['type'],
  x: number,
  y = 0,
  aws: Record<string, unknown> = {},
) => ({ id, type, x, y, params: { aws, azure: {} } })

export const payments: Scenario = {
  id: 'payments',
  title: 'Charged twice',
  brief:
    'The checkout asks the payment company again when something goes wrong. Now customers say they have paid twice. Stop that, and keep payments going through.',
  requestNotes: [
    'Each request is `/pay`, with a `token` (the customer’s name), an `order` and its `amount`.',
    'Answer 200 with `{ status: "paid" }` once the money is taken, and save `order:<order>`.',
    'A card the company says no to gets 402.',
    'The company sometimes fails (503), and sometimes takes the money and loses the answer (504). Its box starts at 1 and 2 in 100, made-up numbers that stars also use.',
    'The load test counts each request as a new customer, so pressing Pay twice is only tried in the tests.',
  ],

  /** Wired up already: the learner's job is to stop it charging twice. */
  createProject(): Project {
    return {
      version: 1,
      scenarioId: 'payments',
      provider: 'aws',
      seed: 1,
      nodes: [
        box('users', 'users', 0),
        box('gateway', 'api-gateway', 240),
        box('app', 'app-server', 480),
        box('db', 'database', 720, -70),
        box('pay', 'payment', 720, 70, { errorPct: 1, lostPct: 2 }),
      ],
      edges: [
        { from: 'users', to: 'gateway' },
        { from: 'gateway', to: 'app' },
        { from: 'app', to: 'db' },
        { from: 'app', to: 'pay' },
      ],
      traffic: {
        rps: 200,
        mix: { pay: 1 },
        durationS: 60,
        pattern: 'steady',
        averageRps: 20,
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
  budgetUsd: 540,
  load,
  notes: {
    database: 'Save each paid order as order:<order>.',
    payment:
      'It remembers a key: asked again with the same one, it answers without taking more money.',
    'load-balancer': 'It stops sending requests to servers that are gone.',
  },
}
