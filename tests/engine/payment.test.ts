// The payment provider: it can say no, fail, or take the money and lose the
// answer. A key makes trying again safe.
import { describe, expect, it } from 'vitest'
import { setupOf } from '../../src/catalog/setup.ts'
import type { ComponentType } from '../../src/catalog/types.ts'
import { addNode } from '../../src/engine/design.ts'
import { buildLoadInput, buildProfileJob } from '../../src/engine/load/job.ts'
import { runProfile } from '../../src/engine/load/profile.ts'
import { runLoad } from '../../src/engine/load/run.ts'
import { paymentTotals } from '../../src/engine/load/soFar.ts'
import { VirtualClock } from '../../src/engine/logic/clock.ts'
import { buildJob, designOf } from '../../src/engine/logic/job.ts'
import { chargesOf } from '../../src/engine/logic/payment.ts'
import { runLogic } from '../../src/engine/logic/run.ts'
import type { Project } from '../../src/engine/project.ts'
import { judgedProject } from '../../src/engine/stars.ts'
import { lineOf, loadHandler } from '../../src/sandbox/compile.ts'
import { blankScenario, createBlankProject } from '../../src/scenarios/blank/index.ts'

const host = () => ({
  clock: new VirtualClock(),
  nextTurn: () => new Promise<void>((resolve) => setImmediate(resolve)),
  load: loadHandler,
  lineOf,
})

const charge = (extra = '') =>
  `await send('pay', { op: 'charge', order: req.token, amount: 30${extra} })`

const once = `async function handle(req, send) {
  const paid = ${charge()}
  return { status: paid.status, body: paid.body }
}`

/** Tries up to three times, unless the answer is a yes or a no. */
const retrying = (extra = '') => `async function handle(req, send) {
  let paid
  for (let i = 0; i < 3; i++) {
    paid = ${charge(extra)}
    if (paid.status === 200 || paid.status === 402) break
  }
  return { status: paid.status, body: paid.body }
}`

const withKey = retrying(', key: req.token')

interface Design {
  /** The app server's code. */
  code?: string
  /** The payment box's settings. */
  pay?: Record<string, unknown>
  /** Put a queue and a second server between the app and the payment. */
  worker?: string
}

/** Users → API gateway → App server → Payment provider, on the blank canvas. */
function design({ code = once, pay = {}, worker }: Design = {}): Project {
  let project: Project = {
    ...createBlankProject(),
    requests: [
      { name: 'buy', path: '/buy', varies: 'users', body: '', p99Ms: 5000, expect: 200 },
    ],
    traffic: { rps: 100, mix: { buy: 1 }, durationS: 60, pattern: 'steady', averageRps: 5 },
  }
  const add = (type: ComponentType, changes: { code?: string; aws?: Record<string, unknown> }) => {
    const added = addNode(project, type, { x: 0, y: 0 })
    project = {
      ...added.project,
      nodes: added.project.nodes.map((node) =>
        node.id === added.id
          ? {
              ...node,
              ...(changes.code && { code: changes.code }),
              params: { ...node.params, aws: { ...node.params.aws, ...changes.aws } },
            }
          : node,
      ),
    }
    return added.id
  }

  const api = add('api-gateway', { code: `async function handle(req, send) { return send('app', req) }` })
  const app = add('app-server', {
    code: worker
      ? `async function handle(req, send) {
  await send('queue', { token: req.token })
  return { status: 202, body: null }
}`
      : code,
  })
  const edges: [string, string][] = [
    ['users', api],
    [api, app],
  ]
  if (worker) {
    const queue = add('queue', {})
    const consumer = add('app-server', { code: worker })
    const pay_ = add('payment', { aws: pay })
    edges.push([app, queue], [queue, consumer], [consumer, pay_])
  } else {
    edges.push([app, add('payment', { aws: pay })])
  }
  return { ...project, edges: edges.map(([from, to]) => ({ from, to })) }
}

async function run(project: Project) {
  const [first, again] = await runLogic(buildJob(project, blankScenario(project)), host())
  return { first: first!, again: again! }
}

/** What the provider did with the first request's charges. */
const done = (result: Awaited<ReturnType<typeof run>>) =>
  chargesOf(result.first).map(({ result, again, lost }) =>
    [result, again && 'again', lost && 'lost'].filter(Boolean).join(' '),
  )

async function profile(project: Project) {
  return runProfile(buildProfileJob(project, blankScenario(project)), host())
}

async function load(project: Project) {
  const result = runLoad(buildLoadInput(project, blankScenario(project), await profile(project)))
  return { result, money: paymentTotals(result.ticks)! }
}

describe('a charge in a test run', () => {
  it('is paid, unless the box says otherwise', async () => {
    const result = await run(design())

    expect(result.first.response).toEqual({ status: 200, body: { paid: true } })
    expect(chargesOf(result.first)).toEqual([
      { component: 'pay', order: 'alice', amount: 30, result: 'paid' },
    ])
  })

  it('can be declined, which takes nothing', async () => {
    const result = await run(design({ pay: { declinePct: 100 } }))

    expect(result.first.response).toEqual({
      status: 402,
      body: { paid: false, reason: 'declined' },
    })
    expect(done(result)).toEqual(['declined'])
  })

  it('can fail, which takes nothing', async () => {
    const result = await run(design({ pay: { errorPct: 100 } }))

    expect(result.first.response!.status).toBe(503)
    expect(done(result)).toEqual(['failed'])
  })

  it('can take the money and lose the answer', async () => {
    const result = await run(design({ pay: { lostPct: 100 } }))

    expect(result.first.response!.status).toBe(504)
    expect(done(result)).toEqual(['paid lost'])
  })

  it('is taken again by a retry that sends no key', async () => {
    const result = await run(design({ code: retrying(), pay: { lostPct: 100 } }))

    expect(done(result)).toEqual(['paid lost', 'paid again lost', 'paid again lost'])
  })

  it('is taken once when every try sends the same key', async () => {
    const result = await run(design({ code: withKey, pay: { lostPct: 100 } }))

    expect(done(result)).toEqual(['paid lost', 'repeat lost', 'repeat lost'])
  })

  it('is remembered from one request to the next', async () => {
    const result = await run(design())

    expect(chargesOf(result.again)[0]).toMatchObject({ result: 'paid', again: true })
  })

  it('refuses a key that was used for something else', async () => {
    const code = `async function handle(req, send) {
  await send('pay', { op: 'charge', order: 1, amount: 30, key: 'k' })
  return await send('pay', { op: 'charge', order: 2, amount: 30, key: 'k' })
}`
    const result = await run(design({ code }))

    expect(result.first.response!.status).toBe(409)
    expect(done(result)).toEqual(['paid'])
  })

  it('takes money with no order named, and can still tell a second go', async () => {
    const code = `async function handle(req, send) {
  await send('pay', { op: 'charge', amount: 30 })
  return await send('pay', { op: 'charge', amount: 30 })
}`
    const result = await run(design({ code }))

    expect(done(result)).toEqual(['paid', 'paid again'])
    // The next request is another purchase.
    expect(chargesOf(result.again)[0]!.again).toBeUndefined()
  })

  it('goes the same way every time it is run', async () => {
    const project = design({ code: retrying(), pay: { declinePct: 30, lostPct: 30 } })

    expect(done(await run(project))).toEqual(done(await run(project)))
  })
})

describe('the payment box’s settings', () => {
  const options = (project: Project) =>
    designOf(project, blankScenario(project)).nodes.find((node) => node.id === 'pay')!.options

  it('reach the code as shares, and only when set', () => {
    expect(options(design())).toBeUndefined()
    expect(options(design({ pay: { declinePct: 25, lostPct: 5 } }))).toEqual({
      declineShare: 0.25,
      lostShare: 0.05,
    })
  })

  it('size it in the load test', () => {
    const size = (pay: Record<string, unknown>) => {
      const project = design({ pay })
      return setupOf(project, project.nodes.find((node) => node.id === 'pay')!).model
    }

    expect(size({})).toMatchObject({ serviceMs: 1500, maxRps: 5000 })
    expect(size({ answerMs: 200, rateLimit: 50, errorPct: 10 })).toMatchObject({
      serviceMs: 200,
      maxRps: 50,
      failShare: 0.1,
    })
  })

  it('go back to their defaults when stars are judged', () => {
    const project = design({ pay: { declinePct: 25, errorPct: 5, lostPct: 5, answerMs: 10 } })
    const judged = judgedProject(project, blankScenario(project))

    expect(judged.nodes.find((node) => node.id === 'pay')!.params.aws).toEqual({})
  })
})

describe('a load run', () => {
  it('looks for no new paths when nothing is set', async () => {
    const [found] = await profile(design())

    // Everything answers, or one of the three calls is turned away.
    expect(found!.variants).toHaveLength(4)
    const kinds = found!.variants.flatMap((variant) => variant.decisions.map((item) => item.kind))
    expect(kinds).not.toContain('chance')
  })

  it('counts those charged and told it failed', async () => {
    const { result, money } = await load(design({ pay: { lostPct: 20 } }))

    expect(money.charged).toBeCloseTo(6000, -2)
    expect(money.toldFailed).toBeCloseTo(1200, -2)
    expect(money.twice).toBe(0)
    expect(result.summary.errorRate).toBeCloseTo(0.2, 2)
  })

  it('counts those charged twice by retries with no key', async () => {
    const { money } = await load(design({ code: retrying(), pay: { lostPct: 20 } }))

    expect(money.twice).toBeCloseTo(1200, -2)
    // All three answers lost.
    expect(money.toldFailed).toBeCloseTo(48, -1)
  })

  it('finds no one charged twice once they send a key', async () => {
    const { money } = await load(design({ code: withKey, pay: { lostPct: 20 } }))

    expect(money.charged).toBeCloseTo(6000, -2)
    expect(money.twice).toBe(0)
  })

  it('doesn’t call a “no” that is passed on an error', async () => {
    const { result, money } = await load(design({ pay: { declinePct: 30 } }))

    expect(result.summary.errorRate).toBe(0)
    expect(money.charged).toBeCloseTo(4200, -2)
  })

  it('sends a provider that fails more tries', async () => {
    const { result } = await load(design({ code: retrying(), pay: { errorPct: 50 } }))

    // 100, then half of them again, then half of those.
    expect(result.ticks[30]!.nodes.pay!.arrivals).toBeCloseTo(175, -1)
    expect(result.summary.errorRate).toBeCloseTo(0.125, 2)
  })

  it('turns away what is over its limit', async () => {
    const { result } = await load(design({ pay: { rateLimit: 50 } }))

    expect(result.summary.errorRate).toBeCloseTo(0.5, 1)
    expect(result.bottleneck.component).toBe('pay')
  })

  it('says nothing about money without a payment box', async () => {
    const project = design({ code: `async function handle() { return { status: 200, body: 1 } }` })
    const result = runLoad(
      buildLoadInput(project, blankScenario(project), await profile(project)),
    )

    expect(paymentTotals(result.ticks)).toBeNull()
  })
})

describe('a payment behind a queue', () => {
  const worker = (extra = '') => `async function handle(req, send) {
  const paid = await send('pay', { op: 'charge', order: req.token, amount: 30${extra} })
  return { status: paid.status === 200 ? 200 : 503, body: null }
}`

  it('is taken again when the message is tried again', async () => {
    const { money } = await load(design({ worker: worker(), pay: { lostPct: 20 } }))

    expect(money.charged).toBeCloseTo(6000, -2)
    expect(money.twice).toBeCloseTo(1200, -2)
    // Users were answered long before.
    expect(money.toldFailed).toBe(0)
  })

  it('is taken once with a key', async () => {
    const { money } = await load(design({ worker: worker(', key: req.token'), pay: { lostPct: 20 } }))

    expect(money.twice).toBe(0)
  })
})
