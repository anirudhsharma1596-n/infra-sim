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

export const clicks: Scenario = {
  id: 'clicks',
  title: 'Track every click',
  brief:
    'A site counts what people click, while they wait. Make it keep up when everyone clicks at once, count every click once, and lose none.',
  requestNotes: [
    'Each request has a `token`, the user’s name.',
    '`/click` with a `page` answers 202.',
    '`/count` with a `page` answers `{ clicks }`.',
    '`/last` answers `{ page }`, the page this user clicked last.',
    'Every click on `pricing` also emails `sales`.',
    'Each click should be dealt with within 5 seconds.',
  ],

  /** Wired up already, with the clicks counted as they come in. */
  createProject(): Project {
    return {
      version: 1,
      scenarioId: 'clicks',
      provider: 'aws',
      seed: 1,
      nodes: [
        box('users', 'users', 0),
        box('lb', 'load-balancer', 240),
        box('app', 'app-server', 480),
        box('db', 'database', 720),
      ],
      edges: [
        { from: 'users', to: 'lb' },
        { from: 'lb', to: 'app' },
        { from: 'app', to: 'db' },
      ],
      traffic: {
        rps: 1000,
        mix: { click: 0.8, count: 0.2 },
        durationS: 60,
        pattern: 'steady',
        averageRps: DEFAULT_AVERAGE_RPS / 5,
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
  budgetUsd: 1_300,
  load,
  notes: {
    database: 'It starts with { clicks: 0 } under page:home, page:pricing and page:docs.',
    stream:
      'Send it { key, value }. Each box it points to reads every event, as { key, value, partition, offset }.',
    'email-sms': 'It takes about half a second, and answers 503 when it is down.',
    'load-balancer': 'It spreads the requests over your servers.',
  },
}
