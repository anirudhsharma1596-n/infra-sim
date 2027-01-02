import type { ComponentType } from '../../catalog/types.ts'
import type { LogicRequest, RequestRun, ScenarioTest } from '../../engine/logic/types.ts'
import { wantStatus } from '../checks.ts'

const entry: ComponentType[] = ['websocket']

const event = (
  path: string,
  token: string,
  connection = `${token}-1`,
  extra: Record<string, unknown> = {},
): LogicRequest['request'] => ({ path, token, room: 'team', connection, ...extra })

const join = (token: string, connection?: string) => event('/connect', token, connection)
const leave = (token: string) => event('/disconnect', token)
const say = (text: string) => event('/send', 'ann', undefined, { text })

const everyone = [join('ann'), join('bob'), join('carol')]

/** The connections that were given these words. */
const got = (run: RequestRun, words: string) =>
  (run.pushed ?? [])
    .filter((push) => push.status === 200 && JSON.stringify(push.data).includes(words))
    .map((push) => push.to)

/** Whether anything was sent there, even if it didn't arrive. */
const tried = (run: RequestRun, connection: string) =>
  (run.pushed ?? []).some((push) => push.to === connection)

/** Null when all of these were given the words. */
function reached(run: RequestRun, words: string, connections: string[], otherwise: string) {
  const status = wantStatus(run, 200)
  if (status) return status
  const seen = got(run, words)
  const missed = connections.filter((connection) => !seen.includes(connection))
  return missed.length ? `Nothing reached ${missed.join(' or ')}. ${otherwise}` : null
}

export const tests: ScenarioTest[] = [
  {
    id: 'arrives',
    name: 'A message arrives by itself',
    expects: 'Bob gets what Ann says, without asking',
    request: say('Lunch?'),
    before: { sent: [join('ann'), join('bob')] },
    entry,
    check: (run) =>
      reached(
        run,
        'Lunch?',
        ['bob-1'],
        'Send it to each connection with send(\'socket\', { to, data }).',
      ),
  },
  {
    id: 'servers',
    name: 'It arrives with more than one server',
    expects: 'Ann and Bob are handled by different servers, and Bob still gets it',
    request: say('Lunch?'),
    before: { sent: [join('ann'), join('bob')] },
    apart: true,
    entry,
    check: (run) =>
      reached(
        run,
        'Lunch?',
        ['bob-1'],
        'A server only remembers who connected to it. Keep who is online in a database.',
      ),
  },
  {
    id: 'devices',
    name: 'Every device gets it',
    expects: 'Bob is on a phone and a laptop, and both get the message',
    request: say('Lunch?'),
    before: { sent: [join('ann'), join('bob', 'bob-1'), join('bob', 'bob-2')] },
    apart: true,
    entry,
    check: (run) =>
      reached(run, 'Lunch?', ['bob-1', 'bob-2'], 'Keep every connection, not one for each person.'),
  },
  {
    id: 'together',
    name: 'Two who join at the same moment both count',
    expects: 'Bob and Carol join at once, and both get the next message',
    request: say('Lunch?'),
    before: { sent: [join('ann'), { together: [join('bob'), join('carol')] }] },
    apart: true,
    entry,
    check: (run) =>
      reached(
        run,
        'Lunch?',
        ['bob-1', 'carol-1'],
        'If you read the list, change it and put it back, two at once overwrite each other. addItem adds in one step.',
      ),
  },
  {
    id: 'left',
    name: 'Who has left isn’t sent to',
    expects: 'Nothing is sent to Bob after they leave, and Carol still gets it',
    request: say('Lunch?'),
    before: { sent: [...everyone, leave('bob')] },
    apart: true,
    entry,
    check: (run) =>
      reached(run, 'Lunch?', ['carol-1'], 'Everyone still connected should get it.') ??
      (tried(run, 'bob-1')
        ? 'It was still sent to bob-1, who had left. Take the connection off on /disconnect.'
        : null),
  },
  {
    id: 'dead',
    name: 'A phone that dies is forgotten',
    expects: 'Bob’s phone dies without leaving. After one try, nothing more is sent to it',
    request: say('Second'),
    before: { sent: [...everyone, { dies: 'bob-1' }, say('First')] },
    apart: true,
    entry,
    check: (run) =>
      reached(run, 'Second', ['carol-1'], 'One dead connection shouldn’t stop the others.') ??
      (tried(run, 'bob-1')
        ? 'bob-1 is gone and was sent to again. When sending answers 410, take it off the list.'
        : null),
  },
  {
    id: 'missed',
    name: 'Whoever was away can catch up',
    expects: 'Bob comes back, and /history has what was said meanwhile',
    request: event('/history', 'bob', 'bob-2'),
    before: {
      sent: [join('ann'), join('bob'), leave('bob'), say('Lunch at one?'), join('bob', 'bob-2')],
    },
    apart: true,
    entry,
    check: (run) => {
      const status = wantStatus(run, 200)
      if (status) return status
      return JSON.stringify(run.response!.body ?? null).includes('Lunch at one?')
        ? null
        : 'What was said while Bob was away isn’t there. Keep each message, and answer /history with { messages }.'
    },
  },
  {
    id: 'rooms',
    name: 'A message stays in its room',
    expects: 'Zed is in another room and gets nothing',
    request: say('Lunch?'),
    before: {
      sent: [join('ann'), join('bob'), { ...join('zed'), room: 'crew' }],
    },
    apart: true,
    entry,
    check: (run) =>
      reached(run, 'Lunch?', ['bob-1'], 'Send it to everyone in the sender’s room.') ??
      (tried(run, 'zed-1') ? 'Zed is in another room. Keep a list for each room.' : null),
  },
]
