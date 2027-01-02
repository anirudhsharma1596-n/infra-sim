// The traffic when a sale opens. The number of fans is made up, and the app says
// so.
import type { ScenarioLoad } from '../../engine/load/types.ts'
import type { LogicRequest } from '../../engine/logic/types.ts'

const entry: LogicRequest['entry'] = ['api-gateway', 'load-balancer', 'cdn']

/** The same request from two fans, for the show on sale. */
const byFan = (path: string): [LogicRequest['request'], LogicRequest['request']] => [
  { path, token: 'alice', show: 'rock' },
  { path, token: 'bob', show: 'rock' },
]

export const load: ScenarioLoad = {
  requests: [
    {
      name: 'buy',
      label: 'Buy',
      p99Ms: 500,
      responseKb: 1,
      entry,
      samples: byFan('/buy'),
      varies: 'users',
    },
    {
      name: 'left',
      label: 'Tickets left',
      p99Ms: 150,
      responseKb: 1,
      entry,
      samples: byFan('/left'),
      varies: 'users',
    },
  ],
  audience: { videos: 1, users: 100_000, skew: 0.8 },
  maxErrorRate: 0.001,
  // Enough that the load test never runs out.
  data: { database: { 'show:rock': { left: 1_000_000 } }, storage: {} },
}
