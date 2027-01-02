import type { ComponentDef } from './types.ts'

/** The ways it can count, each its own entry in the menu of boxes. */
export const limiterTypes = [
  {
    value: 'fixed-window',
    label: 'Fixed window',
    help: 'Counts requests in each window, then refuses until the next one. What is behind gets traffic in jumps, and twice the limit can pass where two windows meet.',
  },
  {
    value: 'sliding-window',
    label: 'Sliding window',
    help: 'Never lets more than the limit through in any window. The rest are refused. Under a long flood, that still comes in jumps.',
  },
  {
    value: 'token-bucket',
    label: 'Token bucket',
    help: 'Lets a short burst through, then settles to a steady rate.',
  },
  {
    value: 'leaky-bucket',
    label: 'Leaky bucket',
    help: 'Makes requests wait in line and lets them out evenly. What is behind stays calm, but requests take longer.',
  },
] as const

export const rateLimiter: ComponentDef = {
  type: 'rate-limiter',
  idPrefix: 'limiter',
  label: 'Rate limiter',
  name: { aws: 'Your own, on EC2', azure: 'Your own, on a VM' },
  help: 'Lets through so many requests a second and holds back the rest, which get a 429 answer. You run this one yourself: AWS has no box like it, and its API Gateway always uses a token bucket.',
  runtime: 'forward',
  calls: 'any',
}
