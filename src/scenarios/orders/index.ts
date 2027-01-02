import type { Scenario } from '../../engine/logic/types.ts'
import { DEFAULT_AVERAGE_RPS, type Project } from '../../engine/project.ts'
import { data } from './data.ts'
import { load } from './load.ts'
import { consumerCode, pythonConsumerCode, pythonStarterCode, starterCode } from './starter.ts'
import { tests } from './tests.ts'

export const orders: Scenario = {
  id: 'orders',
  title: 'Order placed',
  brief:
    'Someone places an order. Email, text messages and the warehouse must all hear about it, and checkout mustn’t wait for any of them.',
  requestNotes: [
    'Each request has a `token`, the user’s name.',
    '`/order` with an `item` answers 202, and the order is saved.',
    'Then the user gets an email and a text, and the warehouse marks the order `packing`.',
    '`/status` shows the user’s order.',
    'Each message should be handled within 5 seconds.',
  ],

  createProject(): Project {
    return {
      version: 1,
      scenarioId: 'orders',
      provider: 'aws',
      seed: 1,
      nodes: [{ id: 'users', type: 'users', x: 0, y: 0, params: { aws: {}, azure: {} } }],
      edges: [],
      traffic: {
        rps: 1000,
        mix: { order: 0.3, status: 0.7 },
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
  python: { starterCode: pythonStarterCode, consumerCode: pythonConsumerCode },
  consumerCode,
  budgetUsd: 1_400,
  load,
  notes: {
    database: 'It starts empty.',
    notifications: 'Each queue or server it points to gets its own copy of what you send.',
    queue: 'What arrives on it reaches the server behind it as its request.',
    'email-sms': 'It takes about half a second, and answers 503 when it is down.',
  },
}
