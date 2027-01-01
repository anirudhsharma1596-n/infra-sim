import { isDatabase, type ComponentType } from '../../catalog/types.ts'
import type { Call, RequestRun, ScenarioTest } from '../../engine/logic/types.ts'
import { catalog, recommendations, video } from './data.ts'

const flatten = (call: Call): Call[] => [call, ...call.calls.flatMap(flatten)]
const visits = (run: RequestRun, type: ComponentType) =>
  flatten(run.trace).filter((call) => call.type === type)
/** Calls to a database, whichever one the design uses. */
const stored = (run: RequestRun) => flatten(run.trace).filter((call) => isDatabase(call.type))

const wantStatus = (run: RequestRun, wanted: number) =>
  run.response?.status === wanted
    ? null
    : `Expected status ${wanted}, got ${run.response?.status}.`

/** Same data, whatever order the keys are in. */
function same(a: unknown, b: unknown): boolean {
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return a === b
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) =>
      same((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
    )
  )
}

const isMovieList = (body: unknown) =>
  Array.isArray(body) &&
  body.length > 0 &&
  body.every((movie) => typeof (movie as { title?: unknown } | null)?.title === 'string')

const api: ComponentType[] = ['api-gateway', 'load-balancer', 'cdn']
const media: ComponentType[] = ['cdn', 'api-gateway', 'load-balancer']
const loggedIn = (path: string) => ({ path, token: 'alice' })

export const tests: ScenarioTest[] = [
  {
    id: 'no-token',
    name: 'No token',
    expects: '401, and the app server is not called',
    request: { path: '/catalog' },
    entry: api,
    check: (run) =>
      wantStatus(run, 401) ??
      (visits(run, 'app-server').length
        ? 'The app server was called. Turn the request away before it gets that far.'
        : null),
  },
  {
    id: 'catalog-first',
    name: 'First catalog load',
    expects: '200, with the list from the database',
    request: loggedIn('/catalog'),
    entry: api,
    check: (run) =>
      wantStatus(run, 200) ??
      (stored(run).some((call) => call.op === 'get' && call.key === 'catalog')
        ? null
        : "The database wasn't asked for the catalog.") ??
      (same(run.response?.body, catalog)
        ? null
        : 'The body should be the list the database returned.'),
  },
  {
    id: 'catalog-second',
    name: 'Second catalog load',
    expects: '200, from the cache, without calling the database',
    request: loggedIn('/catalog'),
    entry: api,
    check: (run) =>
      wantStatus(run, 200) ??
      (stored(run).length
        ? 'The database was called again. Keep the list in the Cache after the first load.'
        : null) ??
      (visits(run, 'cache').some((call) => call.op === 'get' && call.status === 200)
        ? null
        : "The list didn't come from the Cache.") ??
      (same(run.response?.body, catalog) ? null : 'The body should be the movie list.'),
  },
  {
    id: 'video-first',
    name: 'First video play',
    expects: '200, through the CDN from storage',
    request: { path: '/video/7' },
    entry: media,
    check: (run) =>
      wantStatus(run, 200) ??
      (visits(run, 'cdn').length ? null : "The request didn't go through a CDN.") ??
      (visits(run, 'object-storage').length ? null : "Storage wasn't asked for the video.") ??
      (same(run.response?.body, video) ? null : 'The body should be the file from storage.'),
  },
  {
    id: 'video-replay',
    name: 'Video replay',
    expects: '200, without calling storage',
    request: { path: '/video/7' },
    entry: media,
    check: (run) =>
      wantStatus(run, 200) ??
      (visits(run, 'object-storage').length
        ? "Storage was called again. Keep the video in the CDN's memory the first time."
        : null) ??
      (same(run.response?.body, video) ? null : 'The body should be the video file.'),
  },
  {
    id: 'recommend',
    name: 'Recommendations',
    expects: '200, with history from the database and the list from the LLM',
    request: loggedIn('/recommend'),
    entry: api,
    check: (run) =>
      wantStatus(run, 200) ??
      (stored(run).some((call) => call.op === 'get' && call.key === 'history:alice')
        ? null
        : "The watch history wasn't read from the database (key history:alice).") ??
      (visits(run, 'ai-model').some((call) => call.status === 200)
        ? null
        : "The LLM didn't give a list. Send it { op: 'recommend', history }.") ??
      (same(run.response?.body, recommendations)
        ? null
        : 'The body should be the list the LLM returned.'),
  },
  {
    id: 'ai-down',
    name: 'AI is down',
    expects: '200, with a fallback list of movies',
    request: loggedIn('/recommend'),
    entry: api,
    down: ['ai-model'],
    check: (run) =>
      wantStatus(run, 200) ??
      (isMovieList(run.response?.body)
        ? null
        : 'With the LLM down, answer with a fallback list of movies.'),
  },
]
