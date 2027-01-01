import type { Scenario } from '../../engine/logic/types.ts'
import { DEFAULT_AVERAGE_RPS, type Project } from '../../engine/project.ts'
import { data } from './data.ts'
import { load } from './load.ts'
import { consumerCode, pythonConsumerCode, pythonStarterCode, starterCode } from './starter.ts'
import { tests } from './tests.ts'

export const shop: Scenario = {
  id: 'shop',
  title: 'Online shop',
  brief:
    'Build an online shop: browse, add to the cart, order and pay. The payment company is slow, and your users shouldn’t wait for it.',
  requestNotes: [
    'Each request has a `token`, the user’s name.',
    '`/products` and `/product/3` show what is for sale.',
    '`/cart` with an `item` answers 200.',
    '`/order` answers 202. The card is charged afterwards.',
    '`/orders` shows the user’s order, which says `paid` once it is.',
  ],

  createProject(): Project {
    return {
      version: 1,
      scenarioId: 'shop',
      provider: 'aws',
      seed: 1,
      nodes: [{ id: 'users', type: 'users', x: 0, y: 0, params: { aws: {}, azure: {} } }],
      edges: [],
      traffic: {
        rps: 2000,
        mix: { browse: 0.45, product: 0.3, cart: 0.15, order: 0.05, status: 0.05 },
        durationS: 60,
        pattern: 'steady',
        averageRps: DEFAULT_AVERAGE_RPS,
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
  budgetUsd: 2_850,
  load,
  notes: {
    database: "It holds 'products' and 'product:1' to 'product:6'.",
    cache: 'It starts empty.',
    queue: 'What you send arrives at the server behind it as its request.',
    payment: 'It takes a second or two, and answers 503 when it is down.',
  },
}
