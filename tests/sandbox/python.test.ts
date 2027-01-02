import { beforeAll, describe, expect, it } from 'vitest'
import { example as dsaExample } from '../../src/dsa/engine/examples.ts'
import { labs } from '../../src/engine/labs/index.ts'
import { runLab } from '../../src/engine/labs/types.ts'
import { VirtualClock } from '../../src/engine/logic/clock.ts'
import { runLogic } from '../../src/engine/logic/run.ts'
import type { Call, LogicJob, LogicRequest } from '../../src/engine/logic/types.ts'
import { lineOf, loadBlock } from '../../src/sandbox/compile.ts'
import { createPython, type PythonRuntime } from '../../src/sandbox/python.ts'
import { loadPythonForTests } from './micropython.ts'

let python: PythonRuntime

beforeAll(async () => {
  python = createPython(await loadPythonForTests(), 1)
})

const nodes = (code: Record<string, string>): LogicJob['design']['nodes'] => [
  { id: 'users', type: 'users', code: '' },
  { id: 'gateway', type: 'api-gateway', code: code.gateway ?? '' },
  { id: 'app', type: 'app-server', code: code.app ?? '' },
  { id: 'db', type: 'database', code: '' },
]

const edges = [
  { from: 'users', to: 'gateway' },
  { from: 'gateway', to: 'app' },
  { from: 'app', to: 'db' },
]

const forward = `async def handle(req, send, memory):
    return await send('app', req)
`

const request: LogicRequest = {
  request: { path: '/items/7', token: 'ana' },
  entry: ['api-gateway'],
}

function run(code: Record<string, string>, requests: LogicRequest[] = [request]) {
  return runLogic(
    {
      kind: 'tests',
      seed: 1,
      design: { nodes: nodes({ gateway: forward, ...code }), edges },
      requests,
      data: { database: { a: 'apple', b: 'banana' }, storage: {}, recommendations: [] },
    },
    {
      clock: new VirtualClock(),
      nextTurn: () => new Promise<void>((resolve) => setImmediate(resolve)),
      load: python.loadHandler,
      lineOf,
    },
  )
}

const app = (body: string) => `async def handle(req, send, memory):\n${body}\n`

const flatten = (call: Call): Call[] => [call, ...call.calls.flatMap(flatten)]

describe('a handler written in Python', () => {
  // The component's blocks are JavaScript, whatever the server is written in.
  it('calls a DSA component and gets its list back', async () => {
    const [result] = await runLogic(
      {
        kind: 'tests',
        seed: 1,
        design: {
          nodes: [
            ...nodes({
              gateway: forward,
              app: app(`    return await send('algo', [2, 7, 11, 15])`),
            }),
            {
              id: 'algo',
              type: 'algorithm',
              code: '',
              algorithm: { ...dsaExample('twosum'), name: 'Two sum' },
            },
          ],
          edges: [...edges, { from: 'app', to: 'algo' }],
        },
        requests: [request],
        data: { database: {}, storage: {}, recommendations: [] },
      },
      {
        clock: new VirtualClock(),
        nextTurn: () => new Promise<void>((resolve) => setImmediate(resolve)),
        load: python.loadHandler,
        loadBlock,
        lineOf,
      },
    )
    expect(result!.error).toBeNull()
    expect(result!.response).toEqual({ status: 200, body: [2, 7] })
  })

  it('gets the request as a dict, calls other components and answers', async () => {
    const [result] = await run({
      app: app(`    stored = await send('db', {'op': 'get', 'key': 'a'})
    return {'status': 200, 'body': [req['path'], req['token'], stored['status'], stored['body']]}`),
    })
    expect(result!.error).toBeNull()
    expect(result!.response!.status).toBe(200)
    expect(result!.response!.body).toEqual(['/items/7', 'ana', 200, 'apple'])
    expect(flatten(result!.trace).map((call) => call.component)).toEqual([
      'users',
      'gateway',
      'app',
      'db',
    ])
  })

  it('waits for one call after another, and for gathered calls side by side', async () => {
    const one = await run({
      app: app(`    first = await send('db', {'op': 'get', 'key': 'a'})
    return {'status': 200, 'body': first['body']}`),
    })
    const two = await run({
      app: app(`    first = await send('db', {'op': 'get', 'key': 'a'})
    second = await send('db', {'op': 'get', 'key': 'b'})
    return {'status': 200, 'body': [first['body'], second['body']]}`),
    })
    const together = await run({
      app: `import asyncio

async def handle(req, send, memory):
    first, second = await asyncio.gather(
        send('db', {'op': 'get', 'key': 'a'}),
        send('db', {'op': 'get', 'key': 'b'}),
    )
    return {'status': 200, 'body': [first['body'], second['body']]}
`,
    })
    expect(together[0]!.response!.body).toEqual(['apple', 'banana'])
    expect(two[0]!.timeMs).toBeGreaterThan(one[0]!.timeMs)
    expect(together[0]!.timeMs).toBe(one[0]!.timeMs)
  })

  it('can split the work into functions of its own', async () => {
    const [result] = await run({
      app: `async def read(send, key):
    return (await send('db', {'op': 'get', 'key': key}))['body']

async def handle(req, send, memory):
    return {'status': 200, 'body': await read(send, 'b')}
`,
    })
    expect(result!.response!.body).toBe('banana')
  })

  it('remembers between requests, in memory and in module variables', async () => {
    const results = await run(
      {
        app: `count = 0

async def handle(req, send, memory):
    global count
    count += 1
    seen = memory.get('seen')
    memory.set('seen', {'times': count})
    return {'status': 200, 'body': [seen, memory.get('missing', 'none')]}
`,
      },
      [request, request],
    )
    expect(results.map((result) => result.response!.body)).toEqual([
      [null, 'none'],
      [{ times: 1 }, 'none'],
    ])
    const visit = flatten(results[1]!.trace).find((call) => call.component === 'app')!
    expect(visit.memory).toEqual([
      { key: 'seen', hit: true },
      { key: 'missing', hit: false },
    ])
  })

  it.each([
    ['a mistake', app(`    x = 1\n    return nothing`), 3, "NameError: name 'nothing' isn't defined"],
    ['a syntax error', app(`    x = = 1\n    return {}`), 2, 'SyntaxError'],
    ['a wrong id', app(`    return await send('cache', {})`), 2, 'There is no component called "cache"'],
    ['no handle', 'x = 1', null, 'Define a function called handle.'],
    ['no answer', app(`    pass`), null, 'handle must return { status, body }.'],
    ['a forgotten await', app(`    return send('db', {})`), null, "wasn't awaited"],
    ['awaiting something else', app(`    import js\n    await js.Promise.resolve(1)`), 3, 'Only send'],
    ['data that can’t be sent', app(`    return await send('db', {'op': {1, 2}})`), 2, 'set'],
  ])('reports %s', async (_, code, line, message) => {
    const [result] = await run({ app: code })
    expect(result!.error?.component).toBe('app')
    expect(result!.error?.message).toContain(message)
    if (line !== null) expect(result!.error?.line).toBe(line)
  })

  it('reports a mistake made while calls run side by side', async () => {
    const [result] = await run({
      app: `from asyncio import gather

async def broken():
    return nothing

async def handle(req, send, memory):
    await gather(broken(), send('db', {'op': 'get', 'key': 'a'}))
    return {'status': 200, 'body': None}
`,
    })
    expect(result!.error).toMatchObject({ component: 'app', line: 4 })
    expect(result!.error!.message).toContain('NameError')
  })

  it('lets the code catch what a call raises', async () => {
    const [result] = await run({
      app: app(`    try:
        await send('nowhere', {})
    except Exception as problem:
        return {'status': 200, 'body': str(problem)}`),
    })
    expect(result!.response!.body).toContain('nowhere')
  })

  it('gets the same random numbers for the same seed', async () => {
    const code = app(`    return {'status': 200, 'body': random.random()}`)
    const again = async () => {
      const fresh = createPython(await loadPythonForTests(), 5)
      const handle = fresh.loadHandler('app', `import random\n${code}`)
      return handle({}, async () => ({ status: 200, body: null }), {
        get: () => undefined,
        set: () => {},
        delete: () => {},
      })
    }
    expect(await again()).toEqual(await again())
  })
})

describe('a lab written in Python', () => {
  const lab = (code: string, entry: string, helpers: Record<string, unknown> = {}) =>
    python.loadLab(code, entry, helpers)

  it('uses the Python way of writing the function’s name', () => {
    const pick = lab('def shard_for(key, servers):\n    return servers[len(key) % len(servers)]', 'shardFor')
    expect(pick('ab', ['a', 'b', 'c'])).toBe('c')
    expect(() => lab('x = 1', 'createTopK')).toThrow('Define a function called create_top_k.')
  })

  it('gives objects whose methods and lists can be used', () => {
    const made = lab(
      `class Store:
    def __init__(self, size):
        self.bits = [0] * size
        self.kept = {}

    def set(self, key, value):
        self.kept[key] = value
        self.bits[len(key)] = 1

    def get(self, key):
        return self.kept.get(key)

def create_filter(size):
    return Store(size)
`,
      'createFilter',
    )(4) as {
      set: (key: string, value: string) => unknown
      get: (key: string) => unknown
      bits: number[]
      other: unknown
    }
    made.set('ab', 'x')
    expect(made.get('ab')).toBe('x')
    expect(made.get('zz')).toBeUndefined()
    expect(made.bits).toEqual([0, 0, 1, 0])
    expect(made.other).toBeUndefined()
    made.bits.fill(0)
    expect(made.bits).toEqual([0, 0, 0, 0])
  })

  it('accepts a dict of functions as an object', () => {
    const made = lab(
      `def create_cache(capacity):
    kept = {}

    def get(key):
        return kept.get(key)

    def set(key, value):
        kept[key] = value

    return {'get': get, 'set': set}
`,
      'createCache',
    )(1) as { get: (key: string) => unknown; set: (key: string, value: string) => void }
    made.set('a', '1')
    expect(made.get('a')).toBe('1')
  })

  it('says which line went wrong', () => {
    const code = 'def create_cache(capacity):\n    return {}[capacity]\n'
    const result = runLab(labs['cache-eviction'], code, {
      load: python.loadLab,
      lineOf: (error) => lineOf(error, 'lab'),
    })
    expect(result.error).toMatchObject({ component: 'createCache', line: 2 })
    expect(result.error!.message).toContain('KeyError')
  })

  it('has every helper a lab offers, and it agrees with the JavaScript one', () => {
    for (const { helpers } of Object.values(labs)) {
      for (const [name, helper] of Object.entries(helpers)) {
        const inPython = lab(`def run(x):\n    return ${name}(x)`, 'run', helpers)
        const values = name === 'hash' ? ['', 'user:42', 'é'] : name === 'sigmoid' ? [-3, 0, 2] : [[1, 2, 3, 4]]
        for (const value of values) {
          const expected = (helper as (x: unknown) => unknown)(value)
          if (typeof expected === 'number') expect(inPython(value)).toBeCloseTo(expected, 12)
          else {
            const got = inPython(value) as number[]
            ;(expected as number[]).forEach((item, i) => expect(got[i]).toBeCloseTo(item, 12))
          }
        }
      }
    }
  })
})
