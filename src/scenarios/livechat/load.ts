// The traffic of a busy chat. The numbers are made up, and the app says so.
import type { ScenarioLoad } from '../../engine/load/types.ts'
import type { LogicRequest } from '../../engine/logic/types.ts'

const entry: LogicRequest['entry'] = ['websocket']
const ROOM = 20

const event = (path: string, room: string, n: number, extra: Record<string, unknown> = {}) => ({
  path,
  token: `${room}-${n}`,
  room,
  connection: `${room}-c${n}`,
  ...extra,
})

/** The same event in two rooms. */
const inRooms = (
  path: string,
  n: number,
  extra: Record<string, unknown> = {},
): [LogicRequest['request'], LogicRequest['request']] => [
  event(path, 'team', n, extra),
  event(path, 'crew', n, extra),
]

/** A room of people, who connect before a message is measured. */
const joined = (room: string) =>
  Array.from({ length: ROOM }, (_, i) => event('/connect', room, i + 1))

export const load: ScenarioLoad = {
  requests: [
    {
      name: 'send',
      label: 'Send a message',
      p99Ms: 100,
      responseKb: 1,
      entry,
      samples: inRooms('/send', 1, { text: 'Lunch?' }),
      before: [joined('team'), joined('crew')],
      varies: 'users',
    },
    {
      name: 'join',
      label: 'Join',
      p99Ms: 500,
      responseKb: 1,
      entry,
      samples: inRooms('/connect', ROOM + 1),
      varies: 'users',
    },
    {
      name: 'history',
      label: 'History',
      p99Ms: 500,
      responseKb: 20,
      entry,
      samples: inRooms('/history', 1),
      varies: 'users',
    },
  ],
  audience: { videos: 1, users: 10_000, skew: 0.8 },
  maxErrorRate: 0.001,
  data: { database: {}, storage: {} },
}
