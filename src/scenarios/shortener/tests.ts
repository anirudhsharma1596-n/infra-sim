import type { ComponentType } from '../../catalog/types.ts'
import type { ScenarioTest } from '../../engine/logic/types.ts'
import { stored, visits, wantStatus } from '../checks.ts'
import { links } from './data.ts'

const entry: ComponentType[] = ['api-gateway', 'load-balancer', 'cdn']

export const tests: ScenarioTest[] = [
  {
    id: 'shorten',
    name: 'Shorten a link',
    expects: '201, with a short code that is stored',
    request: { path: '/shorten', url: 'https://example.com/a/very/long/address?with=parts' },
    entry,
    check: (run) => {
      const wrong = wantStatus(run, 201)
      if (wrong) return wrong
      const { code } = (run.response?.body ?? {}) as { code?: unknown }
      if (typeof code !== 'string' || !/^[\w-]{1,10}$/.test(code)) {
        return 'The body should be { code }, with a code of up to 10 letters and digits.'
      }
      return stored(run).some((call) => call.op === 'put' && call.key === `link:${code}`)
        ? null
        : `The link wasn't stored. Put it in the database under link:${code}.`
    },
  },
  {
    id: 'no-url',
    name: 'Nothing to shorten',
    expects: '400, and nothing is stored',
    request: { path: '/shorten' },
    entry,
    check: (run) =>
      wantStatus(run, 400) ?? (stored(run).length ? 'The database was called anyway.' : null),
  },
  {
    id: 'follow',
    name: 'Follow a link',
    expects: '302, with the long address from the database',
    request: { path: '/docs' },
    entry,
    check: (run) =>
      wantStatus(run, 302, 301) ??
      (stored(run).some((call) => call.op === 'get' && call.key === 'link:docs')
        ? null
        : "The database wasn't asked for link:docs.") ??
      (run.response?.body === links['link:docs']
        ? null
        : 'The body should be the long address.'),
  },
  {
    id: 'follow-again',
    name: 'Follow it again',
    expects: '302, from the cache, without calling the database',
    request: { path: '/docs' },
    entry,
    check: (run) =>
      wantStatus(run, 302, 301) ??
      (stored(run).length
        ? 'The database was called again. Keep the address in the Cache after the first time.'
        : null) ??
      (visits(run, 'cache').some((call) => call.op === 'get' && call.status === 200)
        ? null
        : "The address didn't come from the Cache.") ??
      (run.response?.body === links['link:docs']
        ? null
        : 'The body should be the long address.'),
  },
  {
    id: 'unknown',
    name: 'Unknown code',
    expects: '404',
    request: { path: '/nothing-here' },
    entry,
    check: (run) => wantStatus(run, 404),
  },
]
