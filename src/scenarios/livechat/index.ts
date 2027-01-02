import type { Scenario } from '../../engine/logic/types.ts'
import { DEFAULT_AVERAGE_RPS, type Project, type ProjectNode } from '../../engine/project.ts'
import { data } from './data.ts'
import { load } from './load.ts'
import { consumerCode, pythonConsumerCode, pythonStarterCode, starterCode } from './starter.ts'
import { tests } from './tests.ts'

const box = (id: string, type: ProjectNode['type'], x: number) => ({
  id,
  type,
  x,
  y: 0,
  params: { aws: {}, azure: {} },
})

export const livechat: Scenario = {
  id: 'livechat',
  title: 'Live chat',
  brief:
    'A team chat, where everyone in a room sees a message the moment it is said. Make it work with several servers, and while people come and go.',
  requestNotes: [
    'Everything has a `token` (the user’s name), a `room` and a `connection`.',
    '`/connect` opens a connection, and `/disconnect` closes it.',
    '`/send` with `text` goes to everyone connected to the room.',
    '`/history` answers `{ messages }`, what was said in the room.',
    'A connection can die without `/disconnect`. Sending to it then answers 410.',
    'A room has about 20 people.',
  ],

  /** Wired up already, with each server remembering who connected to it. */
  createProject(): Project {
    return {
      version: 1,
      scenarioId: 'livechat',
      provider: 'aws',
      seed: 1,
      nodes: [
        box('users', 'users', 0),
        box('socket', 'websocket', 240),
        box('lb', 'load-balancer', 480),
        box('app', 'app-server', 720),
        box('db', 'database', 960),
      ],
      edges: [
        { from: 'users', to: 'socket' },
        { from: 'socket', to: 'lb' },
        { from: 'lb', to: 'app' },
        { from: 'app', to: 'socket' },
        { from: 'app', to: 'db' },
      ],
      traffic: {
        rps: 200,
        mix: { send: 0.9, join: 0.05, history: 0.05 },
        durationS: 60,
        pattern: 'steady',
        averageRps: DEFAULT_AVERAGE_RPS / 25,
      },
      failures: [],
      requests: [],
      records: '',
    }
  },

  tests,
  data,
  starterCode,
  python: { starterCode: pythonStarterCode, consumerCode: pythonConsumerCode },
  consumerCode,
  budgetUsd: 1_750,
  load,
  notes: {
    websocket:
      'send(\'socket\', { to: connection, data }) answers 200, or 410 when the connection is gone.',
    database:
      'It starts empty. addItem and removeItem change a list in one step. How big one item may be isn’t modelled.',
    'load-balancer': 'It spreads what arrives over your servers.',
  },
}
