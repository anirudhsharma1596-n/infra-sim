import type { ComponentType } from '../../catalog/types.ts'
import type { Call, LogicRequest, RequestRun, ScenarioTest } from '../../engine/logic/types.ts'
import { stored, wantStatus } from '../checks.ts'

const entry: ComponentType[] = ['api-gateway', 'load-balancer', 'cdn']

type Buyer = { path: '/buy'; token: string; show: string }

const buy = (token: string, show: string): Buyer => ({ path: '/buy', token, show })
const left = (show: string): LogicRequest['request'] => ({ path: '/left', token: 'alice', show })
const fans = (count: number, show: string) =>
  Array.from({ length: count }, (_, i) => buy(`fan${i + 1}`, show))

const succeeded = (call: Call) => call.status >= 200 && call.status < 300

/** Whether the buyer's ticket was saved before they were answered. */
const saved = (run: RequestRun, { token, show }: Buyer) =>
  stored(run).some(
    (call) =>
      call.op === 'put' &&
      call.key === `ticket:${show}:${token}` &&
      succeeded(call) &&
      call.startMs < run.timeMs,
  )

const SAVE = 'Save ticket:<show>:<token> for each person who gets one, and for nobody else.'

/** What is wrong when these all buy at once and `had` tickets are left. */
function sale(run: RequestRun, buyers: Buyer[], had: number): string | null {
  const runs = [run, ...(run.others ?? [])]
  const answered = (status: number) => runs.filter((item) => item.response?.status === status).length
  const got = answered(201)

  if (got > had) {
    const only = had === 1 ? 'was only 1' : `were only ${had}`
    return `${got} people were told they have a ticket, but there ${only}.`
  }
  if (got < Math.min(had, buyers.length)) {
    return `Only ${got} of ${buyers.length} got a ticket, though ${had} ${had === 1 ? 'was' : 'were'} left.`
  }
  if (got + answered(409) !== buyers.length) return 'Those who miss out should get 409.'
  const right = runs.every(
    (item, i) => saved(item, buyers[i]!) === (item.response?.status === 201),
  )
  return right ? null : SAVE
}

/** A test in which they all press Buy at the same moment. */
const atOnce = (buyers: Buyer[], had: number) => ({
  request: buyers[0]!,
  together: buyers.slice(1),
  entry,
  check: (run: RequestRun) => sale(run, buyers, had),
})

const leftIs = (run: RequestRun, wanted: number) =>
  wantStatus(run, 200) ??
  ((run.response?.body as { left?: unknown } | null)?.left === wanted
    ? null
    : `The body should say { left: ${wanted} }, and it says ${JSON.stringify(run.response?.body)}.`)

export const tests: ScenarioTest[] = [
  {
    id: 'buy',
    name: 'Buy a ticket',
    expects: '201, and the ticket is saved',
    request: buy('alice', 'rock'),
    entry,
    check: (run) =>
      wantStatus(run, 201) ?? (saved(run, buy('alice', 'rock')) ? null : SAVE),
  },
  {
    id: 'left',
    name: 'See how many are left',
    expects: '200, with { left: 99 }',
    request: left('rock'),
    entry,
    check: (run) => leftIs(run, 99),
  },
  {
    id: 'last',
    name: 'Two want the last ticket',
    expects: 'One gets it, and the other gets 409',
    ...atOnce([buy('alice', 'jazz'), buy('ben', 'jazz')], 1),
  },
  {
    id: 'sold-out',
    name: 'Sold out stays sold out',
    expects: '409, and no ticket',
    request: buy('cara', 'jazz'),
    entry,
    check: (run) => wantStatus(run, 409) ?? (saved(run, buy('cara', 'jazz')) ? SAVE : null),
  },
  {
    id: 'plenty',
    name: 'Ten at once, with plenty left',
    expects: 'All ten get a ticket',
    ...atOnce(fans(10, 'rock'), 99),
  },
  {
    id: 'rush',
    name: 'Twenty want five tickets',
    expects: 'Five get 201 and fifteen get 409',
    ...atOnce(fans(20, 'comedy'), 5),
  },
  {
    id: 'count',
    name: 'The count is right afterwards',
    expects: '200, with { left: 0 }',
    request: left('comedy'),
    entry,
    check: (run) => leftIs(run, 0),
  },
]
