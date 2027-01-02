// The traffic of a busy site. The number of users is made up, and the app says so.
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
      name: 'click',
      label: 'Click',
      p99Ms: 200,
      responseKb: 1,
      entry,
      // Both on the home page, as the busiest page gets most clicks: a key made
      // from the page sends them all one way.
      samples: byUser('/click', { page: 'home' }),
      varies: 'users',
    },
    {
      name: 'count',
      label: 'Page count',
      p99Ms: 300,
      responseKb: 1,
      entry,
      samples: byUser('/count', { page: 'home' }),
      varies: 'users',
    },
  ],
  audience: { videos: 1, users: 100_000, skew: 0.8 },
  maxErrorRate: 0.001,
  maxQueueWaitS: 5,
  data: { database: {}, storage: {} },
}
