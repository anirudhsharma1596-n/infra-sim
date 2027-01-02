import { describe, expect, it } from 'vitest'
import { labIds, labs, type LabId } from '../../src/engine/labs/index.ts'
import { tasksPerSecond } from '../../src/engine/labs/pool.ts'
import { runLab } from '../../src/engine/labs/types.ts'
import { starters } from '../../src/labs/index.ts'
import { solution as balancer } from '../../src/labs/balancer/solution.ts'
import { solution as bloom } from '../../src/labs/bloom/solution.ts'
import { solution as cache } from '../../src/labs/cache/solution.ts'
import { solution as dpo } from '../../src/labs/dpo/solution.ts'
import { solution as hashing } from '../../src/labs/hashing/solution.ts'
import { solution as limiter } from '../../src/labs/limiter/solution.ts'
import { solution as pool } from '../../src/labs/pool/solution.ts'
import { solution as rlhf } from '../../src/labs/rlhf/solution.ts'
import { solution as sft } from '../../src/labs/sft/solution.ts'
import { solution as topK } from '../../src/labs/topk/solution.ts'
import { solution as trie } from '../../src/labs/trie/solution.ts'
import { lineOf, loadLab } from '../../src/sandbox/compile.ts'

const solutions: Record<LabId, string> = {
  'consistent-hashing': hashing,
  'cache-eviction': cache,
  'rate-limiter': limiter,
  'load-balancing': balancer,
  'thread-pool': pool,
  'bloom-filter': bloom,
  autocomplete: trie,
  'top-k': topK,
  sft,
  dpo,
  rlhf,
}

const run = (id: LabId, code: string) =>
  runLab(labs[id], code, { load: loadLab, lineOf: (error) => lineOf(error, 'lab') })

/** Which tests the code passes. */
function passed(id: LabId, code: string) {
  const result = run(id, code)
  expect(result.error).toBeNull()
  // What comes back from the sandbox has been through a message.
  const judged = labs[id].judge(structuredClone(result.answers))!
  return judged.tests.map((test) => test.passed)
}

const changed = (code: string, from: string, to: string) => {
  expect(code).toContain(from)
  return code.replace(from, to)
}

const Y = true
const N = false

describe('every lab', () => {
  it.each(labIds)('%s: the worked answer passes every test', (id) => {
    const tests = passed(id, solutions[id])

    expect(tests.length).toBeGreaterThan(2)
    expect(tests).toEqual(tests.map(() => true))
  })

  it.each(labIds)('%s: the starter runs, and fails something', (id) => {
    expect(passed(id, starters[id])).toContain(false)
  })

  it.each(labIds)('%s: says so when the function is missing', (id) => {
    const result = run(id, 'const nothing = 1')

    expect(result.error?.message).toBe(`Define a function called ${labs[id].entry}.`)
  })

  it.each(labIds)('%s: names the line a mistake is on', (id) => {
    const code = `function ${labs[id].entry}() {\n  missing()\n}`

    expect(run(id, code).error?.line).toBe(2)
  })

  it.each(labIds)('%s: refuses answers that are not its own', (id) => {
    expect(labs[id].judge({ nonsense: true })).toBeNull()
  })
})

describe('cache eviction', () => {
  it('fails a cache that keeps everything', () => {
    const all = `function createCache() {
  const items = new Map()
  return { get: (key) => items.get(key), set: (key, value) => items.set(key, value) }
}`

    expect(passed('cache-eviction', all)).toEqual([Y, N, N])
  })

  it('fails first in, first out for not beating itself', () => {
    const fifo = changed(cache, '      items.delete(key)\n      items.set(key, value)\n', '')

    expect(passed('cache-eviction', fifo)).toEqual([Y, Y, N])
  })
})

describe('rate limiter', () => {
  it('finds the double burst of a fixed window', () => {
    expect(passed('rate-limiter', starters['rate-limiter'])).toEqual([Y, Y, Y, Y, N, Y])
  })

  it('finds a log that counts the requests it refused', () => {
    const strict = `function createLimiter(limit, windowMs) {
  const seen = new Map()
  return {
    allow(user, now) {
      const recent = (seen.get(user) ?? []).filter((at) => at > now - windowMs)
      recent.push(now)
      seen.set(user, recent)
      return recent.length <= limit
    },
  }
}`

    expect(passed('rate-limiter', strict)).toEqual([Y, Y, Y, Y, Y, N])
  })
})

describe('load balancing', () => {
  it('finds that taking turns copes only while servers are alike', () => {
    expect(passed('load-balancing', starters['load-balancing'])).toEqual([Y, Y, Y, N, N])
  })

  it('finds an answer that is not a server', () => {
    const wrong = `function pick(servers) { return servers[0] }`

    expect(passed('load-balancing', wrong)[0]).toBe(false)
  })
})

describe('thread pool', () => {
  /** A pool written as its two answers, with busy and line kept for it. */
  const made = (submit: string, finish: string) => `function createPool(workers, maxWaiting) {
  let busy = 0
  const line = []
  return {
    submit(task) {
      ${submit}
    },
    finish(task) {
      ${finish}
    },
  }
}`
  const takeFirst = `if (line.length) return line.shift()
      busy--
      return null`
  const bounded = `if (busy < workers) {
        busy++
        return 'run'
      }
      if (line.length >= maxWaiting) return 'reject'
      line.push(task)
      return 'wait'`

  it('finds that a thread for every task has no limit', () => {
    expect(passed('thread-pool', starters['thread-pool'])).toEqual([Y, N, N, N, N, N])
  })

  it('finds a line with no end', () => {
    const endless = made(bounded.replace("return 'reject'", "{ line.push(task); return 'wait' }"), takeFirst)

    expect(passed('thread-pool', endless)).toEqual([Y, Y, Y, N, Y, Y])
  })

  it('finds a pool that takes the newest task first', () => {
    const stack = made(bounded, takeFirst.replace('line.shift()', 'line.pop()'))

    expect(passed('thread-pool', stack)).toEqual([Y, Y, Y, Y, Y, N])
  })

  it('finds threads that are never given the next task', () => {
    const idle = made(bounded, `busy--
      return null`)

    expect(passed('thread-pool', idle).slice(4)).toEqual([N, N])
  })

  it('finds threads that are never freed', () => {
    const stuck = made(bounded, `return line.length ? line.shift() : null`)

    expect(passed('thread-pool', stuck)[0]).toBe(false)
  })

  it('finds that more threads help only with work that waits', () => {
    expect([4, 16, 64].map((threads) => tasksPerSecond(threads, 100, 0))).toEqual([40, 40, 40])
    expect([4, 16, 64].map((threads) => tasksPerSecond(threads, 10, 90))).toEqual([40, 160, 400])
  })

  it('does not start a task that is not waiting', () => {
    const wrong = made(bounded, `return task`)

    expect(passed('thread-pool', wrong).slice(4)).toEqual([N, N])
  })
})

describe('Bloom filter', () => {
  it('finds that one hash says yes far too often', () => {
    expect(passed('bloom-filter', starters['bloom-filter'])).toEqual([Y, Y, Y, N])
  })

  it('finds a filter that remembers the items themselves', () => {
    const cheat = `function createFilter(size) {
  const bits = new Array(size).fill(0)
  const items = new Set()
  return { bits, add: (item) => items.add(item), has: (item) => items.has(item) }
}`

    expect(passed('bloom-filter', cheat)).toEqual([Y, Y, N, N])
  })
})

describe('autocomplete', () => {
  it('finds that the starter does not put the popular words first', () => {
    expect(passed('autocomplete', starters.autocomplete)).toEqual([Y, Y, N, Y, N])
  })

  it('finds a plain list that is not a trie', () => {
    const list = `function createTrie() {
  const words = new Map()
  return {
    root: { next: {} },
    add: (word, weight) => words.set(word, weight),
    suggest: (prefix, k) =>
      [...words]
        .filter(([word]) => word.startsWith(prefix))
        .sort((a, b) => b[1] - a[1])
        .slice(0, k)
        .map(([word]) => word),
  }
}`

    expect(passed('autocomplete', list)).toEqual([N, Y, Y, Y, Y])
  })
})

describe('top K', () => {
  it('finds that the starter keeps no heap', () => {
    expect(passed('top-k', starters['top-k'])).toEqual([Y, Y, N, N])
  })

  it('finds a heap that is not kept in order', () => {
    const lazy = changed(topK, '        heap[at].count = count\n        down(at)', '        heap[at].count = count')

    expect(passed('top-k', lazy)[3]).toBe(false)
  })
})

describe('the training lessons', () => {
  it('find a step that goes the wrong way', () => {
    const uphill = changed(sft, 'score - rate', 'score + rate')

    expect(passed('sft', uphill)).toEqual([N, N, N, N, N])
  })

  it('find a DPO step that ignores the reference model', () => {
    const alone = changed(dpo, 'beta * (margin - before)', 'beta * margin')

    expect(passed('dpo', alone)[2]).toBe(false)
  })

  it('find that RLHF without the penalty runs away from the starting model', () => {
    const greedy = changed(rlhf, 'reward - beta * Math.log(p[i] / referenceP[i])', 'reward')

    expect(passed('rlhf', greedy)).toEqual([Y, N, N, N])
  })

  it('ask for one score for each answer', () => {
    const short = run('sft', 'function sftStep() { return [1] }')

    expect(short.error?.message).toContain('must return 4 numbers')
  })
})
