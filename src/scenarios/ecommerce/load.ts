// The shop's traffic. The numbers of users and products are made up, and the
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
      name: 'browse',
      label: 'Browse',
      p99Ms: 300,
      responseKb: 5,
      entry,
      samples: byUser('/products'),
      varies: 'users',
    },
    {
      name: 'product',
      label: 'Product',
      p99Ms: 300,
      responseKb: 2,
      entry,
      samples: [
        { path: '/product/1', token: 'alice' },
        { path: '/product/2', token: 'alice' },
      ],
      varies: 'items',
    },
    {
      name: 'cart',
      label: 'Add to cart',
      p99Ms: 300,
      responseKb: 1,
      entry,
      samples: byUser('/cart', { item: 3 }),
      varies: 'users',
    },
    {
      name: 'order',
      label: 'Order',
      p99Ms: 500,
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
      samples: byUser('/orders'),
      varies: 'users',
    },
  ],
  audience: { videos: 1, users: 100_000, items: 10_000, skew: 0.8 },
  maxErrorRate: 0.001,
  data: {
    database: { 'order:alice': { status: 'paid' }, 'order:bob': { status: 'paid' } },
    storage: {},
  },
}
