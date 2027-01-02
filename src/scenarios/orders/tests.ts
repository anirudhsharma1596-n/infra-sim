import type { ComponentType } from '../../catalog/types.ts'
import type { Call, RequestRun, ScenarioTest } from '../../engine/logic/types.ts'
import { stored, visits, wantStatus } from '../checks.ts'

const entry: ComponentType[] = ['api-gateway', 'load-balancer', 'cdn']
const order = (token = 'alice', item = 3) => ({ path: '/order', token, item })

const flatten = (call: Call): Call[] => [call, ...call.calls.flatMap(flatten)]
const succeeded = (call: Call) => call.status >= 200 && call.status < 300

/** Each message a queue handed to its server, with everything that server then did. */
const deliveries = (run: RequestRun) =>
  visits(run, 'queue')
    .flatMap((queue) => queue.calls)
    .map((server) => ({ server, did: flatten(server) }))

const sent = (calls: Call[], op: 'email' | 'sms') =>
  calls.some((call) => call.type === 'email-sms' && call.op === op)

const WHAT = { email: 'email', sms: 'text' } as const

/** One of the two was sent, and only after the user had their answer. */
function wentOut(run: RequestRun, op: 'email' | 'sms'): string | null {
  const calls = visits(run, 'email-sms').filter((call) => call.op === op)
  if (!calls.some(succeeded)) {
    return `No ${WHAT[op]} was sent. Send Email and SMS { op: '${op}', to, text }.`
  }
  return calls.some((call) => call.startMs < run.timeMs)
    ? `The user waited while the ${WHAT[op]} was sent. Send it from a server behind Notifications.`
    : null
}

export const tests: ScenarioTest[] = [
  {
    id: 'order',
    name: 'Place an order',
    expects: '202, and the order is saved',
    request: order(),
    entry,
    check: (run) =>
      wantStatus(run, 202) ??
      (stored(run).some(
        (call) => call.op === 'put' && call.key === 'order:alice' && call.startMs < run.timeMs,
      )
        ? null
        : "The order wasn't saved before the answer. Put it under order:alice."),
  },
  {
    id: 'one-message',
    name: 'One message tells everyone',
    expects: 'Checkout sends one message to Notifications, and leaves the rest to it',
    request: order(),
    entry,
    check: (run) => {
      const own = visits(run, 'app-server')[0]?.calls ?? []
      const published = own.filter((call) => call.type === 'notifications').length
      if (published === 0) {
        return 'Checkout sent nothing to Notifications. Send it one message about the order.'
      }
      if (published > 1) return 'Checkout sent several messages. One is enough for everyone.'
      return own.some((call) => call.type === 'queue' || call.type === 'email-sms')
        ? 'Checkout still tells someone itself. Let Notifications pass the message on to all of them.'
        : null
    },
  },
  {
    id: 'email',
    name: 'An email is sent',
    expects: 'An email to the user, after checkout has answered',
    request: order(),
    entry,
    check: (run) => wantStatus(run, 202) ?? wentOut(run, 'email'),
  },
  {
    id: 'sms',
    name: 'A text is sent',
    expects: 'A text too, from a server of its own',
    request: order(),
    entry,
    check: (run) =>
      wantStatus(run, 202) ??
      wentOut(run, 'sms') ??
      (deliveries(run).some(({ did }) => sent(did, 'email') && sent(did, 'sms'))
        ? 'One server sends both. If the text then fails, the message comes again and so does the email. Give each its own queue and server.'
        : null),
  },
  {
    id: 'warehouse',
    name: 'The warehouse hears about it',
    expects: 'The order is marked packing, by a server behind a queue of its own',
    request: order(),
    entry,
    check: (run) => {
      const marked = (calls: Call[]) =>
        calls.some((call) => call.type !== 'cache' && call.op === 'put' && call.key === 'order:alice')
      if (wantStatus(run, 202)) return wantStatus(run, 202)
      const own = deliveries(run).find(({ did }) => marked(did))
      if (!own) {
        return 'No server behind a queue marked the order. Give the warehouse its own queue, so nothing is lost while its server is stopped.'
      }
      return sent(own.did, 'email') || sent(own.did, 'sms')
        ? 'The warehouse’s server also tells the user. Give each job its own queue and server.'
        : null
    },
  },
  {
    id: 'provider-down',
    name: 'Email and texts are down',
    expects: '202, and both messages wait on their queues to be tried again',
    request: order('bob', 1),
    entry,
    down: ['email-sms'],
    check: (run) => {
      if (wantStatus(run, 202)) return wantStatus(run, 202)
      for (const op of ['email', 'sms'] as const) {
        const tried = deliveries(run).filter(({ did }) => sent(did, op))
        if (tried.length === 0) {
          return `Nothing holds the ${WHAT[op]} while the provider is down. Put a queue between Notifications and the server that sends it.`
        }
        if (tried.some(({ server }) => succeeded(server))) {
          return `The server that sends the ${WHAT[op]} said the work was done, so it is never sent. Answer with an error when sending fails.`
        }
      }
      return null
    },
  },
  {
    id: 'packed',
    name: 'The warehouse doesn’t mind',
    expects: '200, with { status: "packing" } for the order placed while email was down',
    request: { path: '/status', token: 'bob' },
    entry,
    check: (run) =>
      wantStatus(run, 200) ??
      ((run.response?.body as { status?: unknown } | null)?.status === 'packing'
        ? null
        : 'The body should say { status: "packing" }. The warehouse shouldn’t depend on email or texts.'),
  },
]
