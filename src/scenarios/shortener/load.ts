// The shortener's traffic. How many links there are and how popular they are is
// made up, and the app says so.
import type { ScenarioLoad } from '../../engine/load/types.ts'

export const load: ScenarioLoad = {
  requests: [
    {
      name: 'follow',
      label: 'Follow a link',
      p99Ms: 100,
      responseKb: 1,
      entry: ['api-gateway', 'load-balancer', 'cdn'],
      samples: [{ path: '/docs' }, { path: '/news' }],
      varies: 'items',
    },
    {
      name: 'shorten',
      label: 'Shorten',
      p99Ms: 500,
      responseKb: 1,
      entry: ['api-gateway', 'load-balancer', 'cdn'],
      samples: [
        { path: '/shorten', url: 'https://example.com/one' },
        { path: '/shorten', url: 'https://example.com/two' },
      ],
      varies: 'items',
    },
  ],
  audience: { videos: 1, users: 100_000, items: 1_000_000, skew: 1 },
  maxErrorRate: 0.001,
  data: { database: {}, storage: {} },
}
