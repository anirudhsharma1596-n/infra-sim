// The rate limiter lab: who gets through, and when.
import { z } from 'zod'
import { SimError } from '../logic/errors.ts'
import { defineLab, type LabFunction, type LabTest } from './types.ts'

export const LIMIT = 10
export const WINDOW_MS = 1000

export interface LimiterCall {
  /** Which part of the script the call belongs to. */
  part: 'burst' | 'other' | 'later' | 'edge' | 'steady'
  user: string
  at: number
}

const calls = (part: LimiterCall['part'], user: string, count: number, from: number, step = 0) =>
  Array.from({ length: count }, (_, i) => ({ part, user, at: from + i * step }))

/** Every call, in time order. */
export const script: readonly LimiterCall[] = [
  ...calls('burst', 'ana', 15, 0, 1),
  ...calls('other', 'ben', 10, 20, 1),
  ...calls('later', 'ana', 10, 3000, 1),
  // One early call, then a burst on each side of a whole second.
  ...calls('edge', 'cal', 1, 4000),
  ...calls('edge', 'cal', 9, 4999),
  ...calls('edge', 'cal', 10, 5001),
  ...calls('steady', 'dee', 1000, 10_000, 10),
]

const answersSchema = z.object({ allowed: z.array(z.boolean()).length(script.length) })
export type LimiterAnswers = z.infer<typeof answersSchema>

function ask(load: () => LabFunction): LimiterAnswers {
  const limiter = load()(LIMIT, WINDOW_MS) as { allow?: (user: string, now: number) => unknown }
  if (typeof limiter?.allow !== 'function') {
    throw new SimError('createLimiter must return an object with allow.')
  }
  return { allowed: script.map(({ user, at }) => Boolean(limiter.allow!(user, at))) }
}

function judge({ allowed }: LimiterAnswers): LabTest[] {
  const through = (keep: (call: LimiterCall, index: number) => boolean) => {
    const asked = script.map((call, i) => ({ call, ok: allowed[i]! })).filter(({ call }, i) => {
      return keep(call, i)
    })
    return { asked: asked.length, ok: asked.filter((item) => item.ok).length }
  }

  const first = through((call, i) => call.part === 'burst' && i < LIMIT)
  const over = through((call, i) => call.part === 'burst' && i >= LIMIT)
  const other = through((call) => call.part === 'other')
  const later = through((call) => call.part === 'later')
  const edge = through((call) => call.part === 'edge' && call.at > 4000)
  const steady = through((call) => call.part === 'steady')
  const most = LIMIT * 11
  const least = LIMIT * 9

  return [
    {
      name: 'Lets a user send up to the limit',
      passed: first.ok === first.asked,
      detail: `Ana sent ${first.asked} at once, and ${first.ok} got through.`,
    },
    {
      name: 'Refuses what is over the limit',
      passed: over.ok === 0,
      detail: `Of Ana’s next ${over.asked}, ${over.ok} got through.`,
    },
    {
      name: 'Counts each user on their own',
      passed: other.ok === other.asked,
      detail: `Just after, ${other.ok} of Ben’s ${other.asked} got through.`,
    },
    {
      name: 'Lets the user in again later',
      passed: later.ok === later.asked,
      detail: `3 seconds on, ${later.ok} of Ana’s ${later.asked} got through.`,
    },
    {
      name: 'No double burst where one window ends',
      passed: edge.ok <= LIMIT && edge.ok > 0,
      detail: `Cal sent ${edge.asked} within 2 ms, and ${edge.ok} got through. At most ${LIMIT} should.`,
    },
    {
      name: 'Keeps letting the limit through under pressure',
      passed: steady.ok >= least && steady.ok <= most,
      detail: `Dee asked 100 times a second for 10 s, and ${steady.ok} got through. Between ${least} and ${most} should.`,
    },
  ]
}

export const limiterLab = defineLab({ entry: 'createLimiter', ask, schema: answersSchema, judge })
