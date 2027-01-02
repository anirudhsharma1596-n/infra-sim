// The traffic when orders are placed. The number of users is made up, and the
// app says so.
import type { ScenarioLoad } from '../../engine/load/types.ts'
import type { LogicRequest } from '../../engine/logic/types.ts'

const entry: LogicRequest['entry'] = ['api-gateway', 'load-balancer', 'cdn']

/** The same request from two users. */
const byUser = (
  path: string,
  extra: Record<string, unknown> = {},
): [LogicRequest['request'], LogicRequest['request']] => [
  { path, token: 'alice', ...extra },
  { path, token: 'bob', ...extra },
]

export const load: ScenarioLoad = {
  requests: [
    {
      name: 'order',
      label: 'Order',
      p99Ms: 300,
      responseKb: 1,
      entry,
      samples: byUser('/order', { item: 3 }),
      varies: 'users',
    },
    {
      name: 'status',
      label: 'Order status',
      p99Ms: 300,
      responseKb: 1,
      entry,
      samples: byUser('/status'),
      varies: 'users',
    },
  ],
  audience: { videos: 1, users: 100_000, skew: 0.8 },
  maxErrorRate: 0.001,
  maxQueueWaitS: 5,
  data: {
    database: { 'order:alice': { status: 'packing' }, 'order:bob': { status: 'packing' } },
    storage: {},
  },
}
