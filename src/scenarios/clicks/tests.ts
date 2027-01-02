import type { ComponentType } from '../../catalog/types.ts'
import type { Call, LogicRequest, RequestRun, ScenarioTest } from '../../engine/logic/types.ts'
import { wantStatus } from '../checks.ts'

const entry: ComponentType[] = ['api-gateway', 'load-balancer', 'cdn']
/** Whichever database the design uses. */
const databases: ComponentType[] = ['database', 'postgres', 'mongodb', 'cassandra']

const click = (token: string, page = 'home'): LogicRequest['request'] => ({
  path: '/click',
  token,
  page,
})
const count = (page = 'home'): LogicRequest['request'] => ({ path: '/count', token: 'ann', page })

/** Two clicks on the home page, and one elsewhere. */
const some = [click('bob'), click('carol'), click('bob', 'docs')]

const flatten = (call: Call): Call[] => [call, ...call.calls.flatMap(flatten)]
const emailed = (calls: Call[]) =>
  calls.flatMap(flatten).filter((call) => call.type === 'email-sms' && call.status === 200)

/** The count of the home page should be 2: two people clicked it. */
function twoClicks(run: RequestRun, otherwise: string): string | null {
  const status = wantStatus(run, 200)
  if (status) return status
  const { clicks } = (run.response!.body ?? {}) as { clicks?: unknown }
  if (clicks === 2) return null
  return `The home page was clicked twice, and its count is ${String(clicks)}. ${otherwise}`
}

export const tests: ScenarioTest[] = [
  {
    id: 'counted',
    name: 'Clicks are counted',
    expects: 'After two clicks on the home page, its count is 2',
    request: count(),
    before: { sent: some },
    entry,
    check: (run) => twoClicks(run, 'Count every click, under page:<page> as { clicks }.'),
  },
  {
    id: 'database-down',
    name: 'A click is taken while the database is down',
    expects: '202, with no database to write to',
    request: click('ann'),
    down: databases,
    entry,
    check: (run) => wantStatus(run, 202),
  },
  {
    id: 'none-lost',
    name: 'No click is lost meanwhile',
    expects: 'Clicks made while the database was down are counted once it is back',
    request: count(),
    before: { sent: some, down: databases },
    entry,
    check: (run) =>
      twoClicks(
        run,
        'Put each click on Kafka, and have what reads it answer with an error when it can’t save, so that it gets the click again.',
      ),
  },
  {
    id: 'sales',
    name: 'Sales hear about a pricing click',
    expects: 'An email to sales, after the user has their answer',
    request: click('ann', 'pricing'),
    entry,
    check: (run) => {
      const status = wantStatus(run, 202)
      if (status) return status
      const sent = emailed([run.trace])
      if (sent.length === 0) {
        return 'No email was sent. Send Email and SMS { op: \'email\', to: \'sales\', text }.'
      }
      return sent.some((call) => call.startMs < run.timeMs)
        ? 'The user waited while the email was sent. Send it from a box that reads the stream.'
        : null
    },
  },
  {
    id: 'email-down',
    name: 'Counting goes on while email is down',
    expects: 'Clicks on pricing are counted, though sales can’t be told',
    request: count('pricing'),
    down: ['email-sms'],
    before: { sent: [click('bob', 'pricing'), click('bob', 'pricing')], down: ['email-sms'] },
    entry,
    check: (run) => {
      const status = wantStatus(run, 200)
      if (status) return status
      const { clicks } = (run.response!.body ?? {}) as { clicks?: unknown }
      return clicks === 2
        ? null
        : `Two clicks were made on pricing, and its count is ${String(clicks)}. Let one box count and another send the email: each keeps its own place in the stream.`
    },
  },
  {
    id: 'email-back',
    name: 'The email still goes out once it is back',
    expects: 'Nothing is forgotten while the provider is down',
    request: count('pricing'),
    before: { sent: [click('bob', 'pricing')], down: ['email-sms'] },
    entry,
    check: (run) =>
      emailed(run.caughtUp ?? []).length > 0
        ? null
        : 'No email was sent once the provider was back. Answer with an error when sending fails, and Kafka gives you the click again.',
  },
  {
    id: 'last',
    name: 'The last page is right after a pile-up',
    expects: '/last gives the page of the newest click, though four waited',
    request: { path: '/last', token: 'alice' },
    before: {
      sent: ['home', 'pricing', 'home', 'docs'].map((page) => click('alice', page)),
      down: databases,
    },
    entry,
    check: (run) => {
      const status = wantStatus(run, 200)
      if (status) return status
      const { page } = (run.response!.body ?? {}) as { page?: unknown }
      return page === 'docs'
        ? null
        : `The newest click was on docs, and /last says ${String(page)}. Only events in one partition keep their order, so give one user’s clicks the same key.`
    },
  },
  {
    id: 'twice',
    name: 'Reading it all again counts nothing twice',
    expects: 'The stream is read from the start, and the count is still 2',
    request: count(),
    before: { sent: some, replay: true },
    entry,
    check: (run) =>
      twoClicks(
        run,
        'Note which events you have counted, by partition and offset, and skip them.',
      ),
  },
  {
    id: 'rebuild',
    name: 'The counts can be built again',
    expects: 'The database is lost, and reading the stream again gives the count back',
    request: count(),
    before: { sent: some, lost: databases, replay: true },
    entry,
    check: (run) =>
      twoClicks(
        run,
        'Count from the stream, and keep your notes of what you counted in the database too, so they are lost with the counts.',
      ),
  },
]
