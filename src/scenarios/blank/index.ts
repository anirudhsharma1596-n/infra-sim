// The blank canvas: the learner says which requests there are, and the challenge
// is built from that.
import type { LogicRequest, RequestRun, Scenario, ScenarioTest } from '../../engine/logic/types.ts'
import type { Project, ProjectRequest } from '../../engine/project.ts'

/** The components that can receive a request from Users, best first. */
const ENTRY: LogicRequest['entry'] = ['api-gateway', 'cdn', 'load-balancer', 'websocket']
/** Made up, and shown with the other assumptions. */
const RESPONSE_KB = 5

interface Parsed {
  value: Record<string, unknown>
  problem: string | null
}

/** JSON text that has to be an object. Nothing typed is an empty one. */
function parseObject(text: string, invalid: string, wrongShape: string): Parsed {
  if (!text.trim()) return { value: {}, problem: null }
  try {
    const value: unknown = JSON.parse(text)
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return { value: value as Record<string, unknown>, problem: null }
    }
    return { value: {}, problem: wrongShape }
  } catch {
    return { value: {}, problem: invalid }
  }
}

export function parseRecords(text: string) {
  const { value, problem } = parseObject(
    text,
    'The records aren’t valid JSON, so the databases start empty.',
    'Write the records as { "key": value, … }.',
  )
  return { records: value, problem }
}

export const parseBody = (text: string) =>
  parseObject(
    text,
    'This isn’t valid JSON, so it isn’t sent.',
    'Write what is sent as { "name": value, … }.',
  )

/** Two requests that differ only in what differs between real ones. */
export function samplesOf({
  path,
  varies,
  body,
}: ProjectRequest): [LogicRequest['request'], LogicRequest['request']] {
  const base = { ...parseBody(body).value, path }
  if (varies === 'users') return [{ ...base, token: 'alice' }, { ...base, token: 'bob' }]
  if (varies === 'items') return [{ ...base, id: '7' }, { ...base, id: '8' }]
  return [base, { ...base }]
}

/** Each request twice, so that what gets cached shows the second time. */
function testsOf(requests: ProjectRequest[]): ScenarioTest[] {
  return requests.flatMap((request) => {
    const [sample] = samplesOf(request)
    const check = ({ response }: RequestRun) =>
      response?.status === request.expect
        ? null
        : `Expected status ${request.expect}, got ${response?.status ?? 'no answer'}.`
    const test = (id: string, name: string): ScenarioTest => ({
      id,
      name,
      expects: `status ${request.expect}`,
      request: sample,
      entry: ENTRY,
      ...(request.to && { to: request.to }),
      check,
    })
    return [test(request.name, request.name), test(`${request.name}-again`, `${request.name}, again`)]
  })
}

const handler = `async function handle(req, send) {
  // Answer the request here. await send(id, message) calls a connected box.
  return { status: 200, body: 'Not written yet' }
}
`

const pythonHandler = `async def handle(req, send, memory):
    # Answer the request here. await send(id, message) calls a connected box.
    return {'status': 200, 'body': 'Not written yet'}
`

/** Any box that runs code starts the same way. */
const everyBox = (code: string) => ({
  'api-gateway': code,
  cdn: code,
  'app-server': code,
  agent: code,
  tool: code,
})

export function createBlankProject(): Project {
  return {
    version: 1,
    scenarioId: 'blank',
    provider: 'aws',
    seed: 1,
    nodes: [{ id: 'users', type: 'users', x: 0, y: 0, params: { aws: {}, azure: {} } }],
    edges: [],
    // Far less than the streaming service: a model is slow and costs by the word.
    traffic: {
      rps: 50,
      mix: { ask: 1 },
      durationS: 60,
      pattern: 'steady',
      averageRps: 5,
    },
    failures: [],
    requests: [
      {
        name: 'ask',
        path: '/ask',
        varies: 'items',
        body: '{ "question": "Where is my order?" }',
        p99Ms: 5000,
        expect: 200,
      },
    ],
    records: '',
  }
}

export function blankScenario({
  requests,
  records,
}: Pick<Project, 'requests' | 'records'>): Scenario {
  const stored = parseRecords(records).records
  return {
    id: 'blank',
    title: 'Blank canvas',
    brief: 'Draw any system, say which requests it gets, and see how it copes.',
    createProject: createBlankProject,
    tests: testsOf(requests),
    data: { database: stored, storage: stored, recommendations: ['A first pick', 'A second pick'] },
    starterCode: everyBox(handler),
    python: { starterCode: everyBox(pythonHandler) },
    load: {
      requests: requests.map((request) => ({
        name: request.name,
        label: request.name,
        p99Ms: request.p99Ms,
        responseKb: RESPONSE_KB,
        entry: ENTRY,
        ...(request.to && { to: request.to }),
        samples: samplesOf(request),
        // Samples that are the same never give a key of their own.
        varies: request.varies === 'items' ? 'items' : 'users',
      })),
      audience: { videos: 10_000, users: 100_000, items: 10_000, skew: 0.8 },
      maxErrorRate: 0.001,
      // A model can take a while, so people wait longer than for a page.
      giveUpMs: 60_000,
      data: { database: {}, storage: {} },
    },
    notes: {
      database: 'It starts with the records you write under Requests.',
      'object-storage': 'It starts with the records you write under Requests.',
      cache: 'It starts empty.',
      'vector-db': 'It holds a few sample passages.',
    },
  }
}
