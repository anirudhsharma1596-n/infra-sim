import type { Scenario } from '../../engine/logic/types.ts'
import { DEFAULT_AVERAGE_RPS, type Project } from '../../engine/project.ts'
import { data } from './data.ts'
import { load } from './load.ts'
import { pythonStarterCode, starterCode } from './starter.ts'
import { tests } from './tests.ts'

export const streaming: Scenario = {
  id: 'streaming',
  title: 'Streaming service',
  brief:
    'Build a video streaming service. Users log in, browse the catalog, play videos and get recommendations.',
  requestNotes: [
    '`/catalog` and `/recommend` go to the API gateway, with a token that is the user\'s name.',
    '`/video/7` goes to the CDN.',
  ],

  /** The starting design: just the users. */
  createProject(): Project {
    return {
      version: 1,
      scenarioId: 'streaming',
      provider: 'aws',
      seed: 1,
      nodes: [{ id: 'users', type: 'users', x: 0, y: 0, params: { aws: {}, azure: {} } }],
      edges: [],
      // The default load challenge from the spec; the learner can edit it later.
      traffic: {
        rps: 5000,
        mix: { video: 0.6, catalog: 0.3, recommend: 0.1 },
        durationS: 60,
        pattern: 'steady',
        averageRps: DEFAULT_AVERAGE_RPS,
      },
      failures: [],
      requests: [],
      records: '',
    }
  },

  tests,
  data,
  starterCode,
  python: { starterCode: pythonStarterCode },
  budgetUsd: 65_000,
  load,
  notes: {
    database: "It holds 'catalog', 'popular' and 'history:<name>'.",
    'object-storage': "It holds videos under their paths, such as '/video/7'.",
    cache: 'It starts empty.',
    'ai-model': 'Give it the watch history. It answers 503 when it is down.',
  },
}
