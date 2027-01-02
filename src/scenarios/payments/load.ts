// A busy day at the checkout. Every request is a customer of their own. The
// numbers are made up, and the app says so.
import type { ScenarioLoad } from '../../engine/load/types.ts'
import type { LogicRequest } from '../../engine/logic/types.ts'

const entry: LogicRequest['entry'] = ['api-gateway', 'load-balancer', 'cdn']

export const load: ScenarioLoad = {
  requests: [
    {
      name: 'pay',
      label: 'Pay',
      // Paying takes about 1.5 s, and a few have to try again.
      p99Ms: 5000,
      responseKb: 1,
      entry,
      samples: [
        { path: '/pay', token: 'alice', order: 'L1', amount: 30 },
        { path: '/pay', token: 'bob', order: 'L2', amount: 30 },
      ],
      varies: 'users',
    },
  ],
  audience: { videos: 1, users: 100_000, skew: 0.8 },
  maxErrorRate: 0.001,
  chargesOnce: true,
  data: { database: {}, storage: {} },
}
