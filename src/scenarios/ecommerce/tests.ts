import type { ComponentType } from '../../catalog/types.ts'
import type { RequestRun, ScenarioTest } from '../../engine/logic/types.ts'
import { same, stored, visits, wantStatus } from '../checks.ts'
import { products } from './data.ts'

const entry: ComponentType[] = ['api-gateway', 'load-balancer', 'cdn']
const loggedIn = (path: string, token = 'alice') => ({ path, token })

/** The consumer's answers to the messages this request left on a queue. */
const deliveries = (run: RequestRun) => visits(run, 'queue').flatMap((queue) => queue.calls)

export const tests: ScenarioTest[] = [
  {
    id: 'no-token',
    name: 'No token',
    expects: '401, and the app server is not called',
    request: { path: '/order' },
    entry,
    check: (run) =>
      wantStatus(run, 401) ??
      (visits(run, 'app-server').length
        ? 'The app server was called. Turn the request away before it gets that far.'
        : null),
  },
  {
    id: 'browse',
    name: 'Browse the shop',
    expects: '200, with the products from the database',
    request: loggedIn('/products'),
    entry,
    check: (run) =>
      wantStatus(run, 200) ??
      (stored(run).some((call) => call.op === 'get' && call.key === 'products')
        ? null
        : "The database wasn't asked for the products.") ??
      (same(run.response?.body, products)
        ? null
        : 'The body should be the list the database returned.'),
  },
  {
    id: 'browse-again',
    name: 'Browse again',
    expects: '200, from the cache, without calling the database',
    request: loggedIn('/products'),
    entry,
    check: (run) =>
      wantStatus(run, 200) ??
      (stored(run).length
        ? 'The database was called again. Keep the products in the Cache.'
        : null) ??
      (same(run.response?.body, products) ? null : 'The body should be the product list.'),
  },
  {
    id: 'product',
    name: 'Look at a product',
    expects: '200, with that product',
    request: loggedIn('/product/3'),
    entry,
    check: (run) =>
      wantStatus(run, 200) ??
      (same(run.response?.body, products[2]) ? null : 'The body should be product 3.'),
  },
  {
    id: 'cart',
    name: 'Add to the cart',
    expects: '200, and the cart is stored',
    request: { ...loggedIn('/cart'), item: 3 },
    entry,
    check: (run) =>
      wantStatus(run, 200) ??
      (stored(run).some((call) => call.op === 'put' && call.key === 'cart:alice')
        ? null
        : "The cart wasn't stored. Put it under cart:alice."),
  },
  {
    id: 'order',
    name: 'Place an order',
    expects: '202 at once; the card is charged afterwards, through a queue',
    request: { ...loggedIn('/order'), item: 3 },
    entry,
    check: (run) =>
      wantStatus(run, 202) ??
      (visits(run, 'payment').some((call) => call.startMs < run.timeMs)
        ? 'The card was charged while the user waited. Put the order on a queue, and charge from the server behind it.'
        : null) ??
      (visits(run, 'queue').length ? null : 'Nothing was put on a queue.') ??
      (visits(run, 'payment').some((call) => call.status === 200)
        ? null
        : "No charge was answered with a yes. Send the payment provider { op: 'charge', order, amount }."),
  },
  {
    id: 'paid',
    name: 'The order is paid',
    expects: '200, with { status: "paid" }',
    request: loggedIn('/orders'),
    entry,
    check: (run) =>
      wantStatus(run, 200) ??
      ((run.response?.body as { status?: unknown } | null)?.status === 'paid'
        ? null
        : 'The body should say { status: "paid" }. Record it once the payment has gone through.'),
  },
  {
    id: 'payment-down',
    name: 'Payment is down',
    expects: '202, and the order stays on the queue to be tried again',
    request: { ...loggedIn('/order', 'bob'), item: 1 },
    entry,
    down: ['payment'],
    check: (run) =>
      wantStatus(run, 202) ??
      (deliveries(run).length ? null : 'Nothing took the order off the queue.') ??
      (deliveries(run).some((call) => call.status >= 200 && call.status < 300)
        ? 'The server behind the queue said the work was done, so the order is lost. Answer with an error when the payment fails.'
        : null),
  },
]
