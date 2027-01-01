// The load balancing lab: which server gets each request.
import { z } from 'zod'
import { createRng } from '../rng.ts'
import { defineLab, type LabFunction, type LabTest } from './types.ts'

export const SERVERS = ['A', 'B', 'C', 'D']
/** Requests a server can work on at once. */
const SLOTS = 4
const GAP_MS = 10
const REQUESTS = 2000
export const SLOW = 2

/** Most requests take 50 ms. One in ten takes ten times as long. */
const requests = (() => {
  const random = createRng(11)
  return Array.from({ length: REQUESTS }, (_, i) => ({
    at: i * GAP_MS,
    user: `user${1 + Math.floor(random() * 50)}`,
    ms: random() < 0.1 ? 500 : 50,
  }))
})()

/** How much longer each server takes over the same work. */
export const scenarios = { alike: [1, 1, 1, 1], uneven: [1, 1, 4, 1] }

export type Pick = (
  servers: { id: string; active: number }[],
  req: { id: number; user: string },
) => unknown

const runSchema = z.object({
  sent: z.array(z.number().int().min(0)).length(SERVERS.length),
  /** The most each server had at once, working or waiting. */
  busiest: z.array(z.number().int().min(0)).length(SERVERS.length),
  p50: z.number().min(0),
  p99: z.number().min(0),
  invalid: z.number().int().min(0),
})
export type BalancerRun = z.infer<typeof runSchema>

const percentile = (sorted: number[], share: number) =>
  sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))]!

export function simulate(pick: Pick, speeds: number[]): BalancerRun {
  /** When each request a server has will finish. */
  const held: number[][] = SERVERS.map(() => [])
  const free: number[][] = SERVERS.map(() => Array<number>(SLOTS).fill(0))
  const sent = SERVERS.map(() => 0)
  const busiest = SERVERS.map(() => 0)
  const latencies: number[] = []
  let invalid = 0

  requests.forEach(({ at, user, ms }, i) => {
    held.forEach((finishes, s) => (held[s] = finishes.filter((finish) => finish > at)))
    const servers = SERVERS.map((id, s) => ({ id, active: held[s]!.length }))
    let chosen = SERVERS.indexOf(String(pick(servers, { id: i + 1, user })))
    if (chosen < 0) {
      invalid++
      chosen = 0
    }

    const slots = free[chosen]!
    const slot = slots.indexOf(Math.min(...slots))
    const finish = Math.max(at, slots[slot]!) + ms * speeds[chosen]!
    slots[slot] = finish
    held[chosen]!.push(finish)
    sent[chosen]!++
    busiest[chosen] = Math.max(busiest[chosen]!, held[chosen]!.length)
    latencies.push(finish - at)
  })

  latencies.sort((a, b) => a - b)
  return {
    sent,
    busiest,
    p50: percentile(latencies, 0.5),
    p99: percentile(latencies, 0.99),
    invalid,
  }
}

/** The ways yours is compared with, each fresh for every run. */
export const balancers: { name: string; make: () => Pick }[] = [
  {
    name: 'Taking turns',
    make: () => {
      let next = 0
      return (servers) => servers[next++ % servers.length]!.id
    },
  },
  {
    name: 'At random',
    make: () => {
      const random = createRng(5)
      return (servers) => servers[Math.floor(random() * servers.length)]!.id
    },
  },
  {
    name: 'Fewest in hand',
    make: () => {
      let next = 0
      // Starting somewhere new each time shares out the ties.
      return (servers) => {
        const start = next++ % servers.length
        const order = [...servers.slice(start), ...servers.slice(0, start)]
        return order.reduce((best, server) => (server.active < best.active ? server : best)).id
      }
    },
  },
]

const answersSchema = z.object({ alike: runSchema, uneven: runSchema })
export type BalancerAnswers = z.infer<typeof answersSchema>

function ask(load: () => LabFunction, onStep: (step: number) => void): BalancerAnswers {
  const run = (speeds: number[]) => {
    const pick = load()
    return simulate((servers, req) => pick(servers, req), speeds)
  }
  const alike = run(scenarios.alike)
  onStep(1)
  return { alike, uneven: run(scenarios.uneven) }
}

const count = (value: number) => Math.round(value).toLocaleString('en-US')

function judge({ alike, uneven }: BalancerAnswers): LabTest[] {
  const [turns, , fewest] = balancers
  const even = simulate(turns!.make(), scenarios.alike)
  const best = simulate(fewest!.make(), scenarios.uneven)
  const total = uneven.sent.reduce((sum, n) => sum + n, 0)
  const share = total ? uneven.sent[SLOW]! / total : 0
  const invalid = alike.invalid + uneven.invalid
  const unused = SERVERS.filter((_, i) => alike.sent[i] === 0)

  return [
    {
      name: 'Always names one of the servers',
      passed: invalid === 0,
      detail: invalid
        ? `${count(invalid)} answers weren’t a server’s id, so they went to A.`
        : 'Every answer was a server’s id.',
    },
    {
      name: 'Uses every server',
      passed: unused.length === 0,
      detail: unused.length ? `Nothing went to ${unused.join(', ')}.` : 'All four got requests.',
    },
    {
      name: 'Keeps up when the servers are alike',
      passed: invalid === 0 && alike.p99 <= even.p99 * 1.1,
      detail: `Your p99 is ${count(alike.p99)} ms. Taking turns gets ${count(even.p99)} ms.`,
    },
    {
      name: 'Sends less to a slow server',
      passed: invalid === 0 && share <= 0.18,
      detail: `C, four times slower, got ${Math.round(share * 100)}% of requests. Keep it to 18% or less.`,
    },
    {
      name: 'Stays quick with a slow server',
      passed: invalid === 0 && uneven.p99 <= best.p99 * 1.5,
      detail: `Your p99 is ${count(uneven.p99)} ms. Up to ${count(best.p99 * 1.5)} ms is allowed.`,
    },
  ]
}

export const balancerLab = defineLab({ entry: 'pick', ask, schema: answersSchema, judge })
