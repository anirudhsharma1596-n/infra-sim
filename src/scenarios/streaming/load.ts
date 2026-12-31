// The traffic of the streaming service. The audience and the sizes of the
// responses are made up, and the app says so. The targets are the spec's default
// load challenge.
import type { ScenarioLoad } from '../../engine/load/types.ts'
import { catalog } from './data.ts'

export const load: ScenarioLoad = {
  requests: [
    {
      name: 'video',
      label: 'Video',
      p99Ms: 500,
      /** One stretch of a video. */
      responseKb: 1024,
      entry: ['cdn', 'api-gateway', 'load-balancer'],
      samples: [{ path: '/video/7' }, { path: '/video/8' }],
      varies: 'videos',
    },
    {
      name: 'catalog',
      label: 'Catalog',
      p99Ms: 500,
      responseKb: 5,
      entry: ['api-gateway', 'load-balancer', 'cdn'],
      samples: [
        { path: '/catalog', token: 'alice' },
        { path: '/catalog', token: 'bob' },
      ],
      varies: 'users',
    },
    {
      name: 'recommend',
      label: 'Recommendations',
      p99Ms: 3000,
      responseKb: 2,
      entry: ['api-gateway', 'load-balancer', 'cdn'],
      samples: [
        { path: '/recommend', token: 'alice' },
        { path: '/recommend', token: 'bob' },
      ],
      varies: 'users',
    },
  ],
  audience: { videos: 10_000, users: 100_000, skew: 0.8 },
  maxErrorRate: 0.001,
  data: {
    database: { 'history:bob': [catalog[2]] },
    storage: { '/video/8': { name: 'video 8', format: 'mp4' } },
  },
}
