import type { Scenario } from '../../engine/logic/types.ts'
import { DEFAULT_AVERAGE_RPS, type Project } from '../../engine/project.ts'
import { data } from './data.ts'
import { load } from './load.ts'
import { pythonStarterCode, starterCode } from './starter.ts'
import { tests } from './tests.ts'

export const shortener: Scenario = {
  id: 'shortener',
  title: 'URL shortener',
  brief:
    'Build a link shortener. People turn long addresses into short ones, and far more people follow them.',
  requestNotes: [
    '`/shorten` with a `url` answers 201 with `{ code }`.',
    '`/docs` follows the code `docs`: 302, with the long address as the body.',
  ],

  createProject(): Project {
    return {
      version: 1,
      scenarioId: 'shortener',
      provider: 'aws',
      seed: 1,
      nodes: [{ id: 'users', type: 'users', x: 0, y: 0, params: { aws: {}, azure: {} } }],
      edges: [],
      traffic: {
        rps: 5000,
        mix: { follow: 0.95, shorten: 0.05 },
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
  budgetUsd: 2_600,
  load,
  notes: {
    database: "It holds addresses as 'link:<code>'. 'link:docs' and 'link:news' are there already.",
    cache: 'It starts empty.',
  },
}
