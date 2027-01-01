// The cache eviction lab: what stays in a cache that has no room for everything.
import { z } from 'zod'
import { SimError } from '../logic/errors.ts'
import { zipf } from './sample.ts'
import { defineLab, type LabFunction, type LabTest } from './types.ts'

export const CAPACITY = 100
export const KEYS = 1000
/** Requests in each part of the chart. */
export const WINDOW = 1000

const page = (i: number) => `page:${i + 1}`

/** Popular pages, then a job that reads 1,000 pages once each, then the pages again. */
export const stream: readonly string[] = [
  ...zipf(10 * WINDOW, KEYS, 0.8, 3, page),
  ...Array.from({ length: WINDOW }, (_, i) => `old:${i + 1}`),
  ...zipf(10 * WINDOW, KEYS, 0.8, 4, page),
]
export const SCAN_WINDOW = 10

export interface CacheLike {
  get: (key: string) => unknown
  set: (key: string, value: unknown) => unknown
}

const valueOf = (key: string) => `value of ${key}`
const empty = (found: unknown) => found === undefined || found === null

/** Reads every key through the cache, and counts the hits in each window. */
export function replay(cache: CacheLike, keys: readonly string[] = stream) {
  const windows = Array<number>(Math.ceil(keys.length / WINDOW)).fill(0)
  let wrong = 0
  keys.forEach((key, i) => {
    const found = cache.get(key)
    if (empty(found)) cache.set(key, valueOf(key))
    else if (found === valueOf(key)) windows[Math.floor(i / WINDOW)]!++
    else wrong++
  })
  return { windows, wrong }
}

/** The caches yours is compared with. */
export const policies = {
  /** Keeps nothing at all. */
  none: (): CacheLike => ({ get: () => undefined, set: () => {} }),
  /** Drops whatever has been in longest. */
  fifo: (capacity: number): CacheLike => {
    const items = new Map<string, unknown>()
    return {
      get: (key) => items.get(key),
      set: (key, value) => {
        if (!items.has(key) && items.size >= capacity) items.delete(items.keys().next().value!)
        items.set(key, value)
      },
    }
  },
  /** Drops whatever has gone unused longest. */
  lru: (capacity: number): CacheLike => {
    const items = new Map<string, unknown>()
    return {
      get: (key) => {
        if (!items.has(key)) return undefined
        const value = items.get(key)
        items.delete(key)
        items.set(key, value)
        return value
      },
      set: (key, value) => {
        items.delete(key)
        if (items.size >= capacity) items.delete(items.keys().next().value!)
        items.set(key, value)
      },
    }
  },
  /** Drops whatever has been used least often. */
  lfu: (capacity: number): CacheLike => {
    const items = new Map<string, { value: unknown; uses: number }>()
    return {
      get: (key) => {
        const item = items.get(key)
        if (item) item.uses++
        return item?.value
      },
      set: (key, value) => {
        if (!items.has(key) && items.size >= capacity) {
          let least: string | undefined
          let uses = Infinity
          for (const [other, item] of items) {
            if (item.uses < uses) [least, uses] = [other, item.uses]
          }
          items.delete(least!)
        }
        items.set(key, { value, uses: 1 })
      },
    }
  },
}

/** A cache made by the learner's code. */
export function asCache(made: unknown): CacheLike {
  const cache = made as Partial<CacheLike> | null | undefined
  if (typeof cache?.get !== 'function' || typeof cache.set !== 'function') {
    throw new SimError('createCache must return an object with get and set.')
  }
  return cache as CacheLike
}

const answersSchema = z.object({
  givesBack: z.boolean(),
  emptyWhenMissing: z.boolean(),
  replaces: z.boolean(),
  /** How many of all the keys it still held at the end. */
  held: z.number().int().min(0),
  wrong: z.number().int().min(0),
  windows: z.array(z.number().int().min(0)).length(21),
})
export type CacheAnswers = z.infer<typeof answersSchema>

function ask(load: () => LabFunction, onStep: (step: number) => void): CacheAnswers {
  const create = () => asCache(load()(CAPACITY))

  const small = create()
  small.set('a', 'first')
  small.set('b', 'second')
  const givesBack = small.get('a') === 'first' && small.get('b') === 'second'
  const emptyWhenMissing = empty(small.get('never set'))
  small.set('a', 'third')
  const replaces = small.get('a') === 'third'

  onStep(1)
  const cache = create()
  const { windows, wrong } = replay(cache)
  onStep(2)
  const held = [...new Set(stream)].filter((key) => !empty(cache.get(key))).length

  return { givesBack, emptyWhenMissing, replaces, held, wrong, windows }
}

export const hitRatio = (windows: number[]) =>
  windows.reduce((sum, hits) => sum + hits, 0) / stream.length

export const compared = () =>
  [
    { name: 'Keeps nothing', ...replay(policies.none()) },
    { name: 'First in, first out', ...replay(policies.fifo(CAPACITY)) },
    { name: 'Least recently used', ...replay(policies.lru(CAPACITY)) },
    { name: 'Least often used', ...replay(policies.lfu(CAPACITY)) },
  ].map(({ name, windows }) => ({ name, windows, ratio: hitRatio(windows) }))

const percent = (share: number) => `${(share * 100).toFixed(1)}%`
const count = (value: number) => value.toLocaleString('en-US')

function judge(answers: CacheAnswers): LabTest[] {
  const { givesBack, emptyWhenMissing, replaces, held, wrong, windows } = answers
  const fifo = hitRatio(replay(policies.fifo(CAPACITY)).windows)
  const yours = hitRatio(windows)

  let problem = ''
  if (!givesBack) problem = 'Set two keys, then got them back: they weren’t there.'
  else if (!emptyWhenMissing) problem = 'A key that was never set must give back nothing.'
  else if (!replaces) problem = 'Setting a key again must replace its value.'
  else if (wrong > 0) problem = `${count(wrong)} reads got another key’s value.`

  return [
    {
      name: 'Gives back what was put in',
      passed: !problem,
      detail: problem || 'Set, read, replace and miss all behave.',
    },
    {
      name: `Holds no more than ${CAPACITY}`,
      passed: held > 0 && held <= CAPACITY,
      detail:
        held === 0
          ? 'At the end it held nothing at all.'
          : `At the end it held ${count(held)} keys.`,
    },
    {
      name: 'Beats first in, first out',
      // A cache that holds everything would win without choosing anything.
      passed: !problem && held <= CAPACITY && yours >= fifo + 0.01,
      detail: `Yours answered ${percent(yours)} of reads from the cache. First in, first out answers ${percent(fifo)}, and you need a point more.`,
    },
  ]
}

export const cacheLab = defineLab({ entry: 'createCache', ask, schema: answersSchema, judge })
