// Each test says how the payment company behaves while it runs, so the result
// never depends on chance or on the settings of its box.
import type { ComponentType } from '../../catalog/types.ts'
import { chargesOf } from '../../engine/logic/payment.ts'
import type { Call, LogicRequest, RequestRun, ScenarioTest } from '../../engine/logic/types.ts'
import { stored, visits, wantStatus } from '../checks.ts'

const entry: ComponentType[] = ['api-gateway', 'load-balancer', 'cdn']
/** More tries than this for one payment is not giving up. */
const MOST_TRIES = 5

const pay = (order: string, amount: number, token: string): LogicRequest['request'] => ({
  path: '/pay',
  token,
  order,
  amount,
})

const runsOf = (run: RequestRun) => [run, ...(run.others ?? [])]

/** The charges that took money. */
const taken = (run: RequestRun) =>
  runsOf(run)
    .flatMap(chargesOf)
    .filter((charge) => charge.result === 'paid')

const asked = (run: RequestRun) => visits(run, 'payment')

/** Whether the order was saved after the payment company last answered. */
function saved(run: RequestRun, order: string): boolean {
  const last = asked(run).reduce((end: number, call: Call) => Math.max(end, call.endMs), 0)
  return stored(run).some(
    (call) =>
      call.op === 'put' &&
      call.key === `order:${order}` &&
      call.status >= 200 &&
      call.status < 300 &&
      call.startMs >= last,
  )
}

/** What is wrong with the money for one order, if anything. */
function money(run: RequestRun, order: string, amount: number): string | null {
  const paid = taken(run)
  if (paid.length > 1) return `The customer was charged ${paid.length} times for one order.`
  const [charge] = paid
  if (!charge) {
    return runsOf(run).some((each) => asked(each).some((call) => call.status === 409))
      ? 'The payment company answered 409: that key was used for another payment. Each order needs a key of its own.'
      : "No money was taken. Send the payment provider { op: 'charge', order, amount }."
  }
  return charge.order === order && charge.amount === amount
    ? null
    : `The charge should be for order ${order}, amount ${amount}.`
}

const unsaved = (order: string) => `Save order:${order} once the money has been taken.`

/** Money taken once, a yes, and the order saved. */
const paidOnce = (run: RequestRun, order: string, amount: number) =>
  money(run, order, amount) ??
  wantStatus(run, 200) ??
  ((run.response?.body as { status?: unknown } | null)?.status === 'paid'
    ? null
    : "The body should say { status: 'paid' }.") ??
  (saved(run, order) ? null : unsaved(order))

export const tests: ScenarioTest[] = [
  {
    id: 'paid',
    name: 'A payment goes through',
    expects: '200 with { status: "paid" }, charged once, and the order saved',
    request: pay('A1', 30, 'alice'),
    entry,
    provider: {},
    check: (run) => paidOnce(run, 'A1', 30),
  },
  {
    id: 'declined',
    name: 'The card is declined',
    expects: '402, the card asked only once, and nothing saved',
    request: pay('A2', 45, 'ben'),
    entry,
    provider: { declines: true },
    check: (run) => {
      const times = asked(run).length
      if (times === 0) return 'The payment company was never asked.'
      if (times > 1) return `The card was declined, and asked ${times} times. A “no” is final.`
      return (
        wantStatus(run, 402) ??
        (saved(run, 'A2') ? 'The order was saved, though the card was declined.' : null)
      )
    },
  },
  {
    id: 'retried',
    name: 'The company fails once',
    expects: '200: it goes through on another try',
    request: pay('A3', 20, 'cara'),
    entry,
    provider: { first: ['fail'] },
    check: (run) => paidOnce(run, 'A3', 20),
  },
  {
    id: 'lost',
    name: 'The answer gets lost',
    expects: '200, and charged only once',
    request: pay('A4', 60, 'dan'),
    entry,
    provider: { first: ['lost'] },
    check: (run) => paidOnce(run, 'A4', 60),
  },
  {
    id: 'twice',
    name: 'Pay is pressed twice',
    expects: 'Two presses at once, and one charge',
    request: pay('A5', 25, 'eve'),
    together: [pay('A5', 25, 'eve')],
    entry,
    provider: {},
    check: (run) =>
      money(run, 'A5', 25) ??
      (runsOf(run).some((each) => each.response?.status === 200)
        ? null
        : 'Neither press was answered 200.'),
  },
  {
    id: 'next',
    name: 'The next order is charged too',
    expects: 'The same person’s second order is paid for as well',
    before: { sent: [pay('A6', 30, 'fay')] },
    request: pay('B6', 30, 'fay'),
    entry,
    provider: {},
    check: (run) => paidOnce(run, 'B6', 30),
  },
  {
    id: 'down',
    name: 'The company is down',
    expects: '503 after a few tries, and nothing saved',
    request: pay('A7', 35, 'gus'),
    entry,
    down: ['payment'],
    provider: {},
    check: (run) => {
      const times = asked(run).length
      if (times > MOST_TRIES) {
        return `The company was asked ${times} times for one payment. Give up after a few.`
      }
      return (
        wantStatus(run, 503) ??
        (saved(run, 'A7') ? 'The order was saved, though nothing was paid.' : null)
      )
    },
  },
]
