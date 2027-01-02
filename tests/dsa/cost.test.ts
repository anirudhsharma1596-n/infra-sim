// Counting the steps a canvas takes, and how they grow with the items.
import { describe, expect, it } from 'vitest'
import { newBlock } from '../../src/dsa/engine/blocks.ts'
import {
  costOf,
  costs,
  growth,
  MAX_WORK,
  sampleValues,
  spaceGrowth,
} from '../../src/dsa/engine/cost.ts'
import { example, exampleIds } from '../../src/dsa/engine/examples.ts'
import { createDsa } from '../../src/dsa/engine/run.ts'
import type { Block, BlockKind, DsaDesign } from '../../src/dsa/engine/types.ts'
import { lineOf, loadBlock } from '../../src/sandbox/compile.ts'

const host = { load: loadBlock, lineOf }

const block = (id: string, kind: BlockKind, over: Partial<Block> = {}): Block => ({
  ...newBlock(id, kind, { x: 0, y: 0 }),
  ...over,
})

const input = (setting = '5, 3, 8') => block('input', 'input', { setting })

/** Input → Code → Output, with whatever else the code uses. */
function around(code: string, uses: BlockKind[] = [], over: Partial<Block> = {}): DsaDesign {
  return {
    blocks: [
      input(),
      block('code', 'code', { code, setting: '', ...over }),
      block('output', 'output'),
      ...uses.map((kind) => block(kind, kind, { code: '' })),
    ],
    wires: [
      { from: 'input', to: 'code' },
      { from: 'code', to: 'output' },
      ...uses.map((kind) => ({ from: 'code', to: kind, uses: true })),
    ],
  }
}

/** The steps one run of these values takes. */
function work(design: DsaDesign, values: unknown[]) {
  const result = createDsa(design, host, { record: false, maxMoves: 100_000, count: MAX_WORK })(
    values,
  )
  expect(result.error).toBeNull()
  return result.work
}

const ten = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]

describe('what counts as a step', () => {
  it('counts each value moved along a wire', () => {
    const straight: DsaDesign = {
      blocks: [input(), block('output', 'output')],
      wires: [{ from: 'input', to: 'output' }],
    }
    expect(work(straight, ten)).toBe(10)
    // Two wires, so two moves for each value.
    expect(work(around('return i'), ten)).toBe(20)
  })

  it('counts each turn of a loop in your code', () => {
    const code = 'for (let k = 0; k < 3; k++) {}\nreturn i'
    expect(work(around(code), ten)).toBe(20 + 30)
    // A loop with no braces, and the other kinds of loop.
    expect(work(around('let k = 0\nwhile (k < 3) k++\nreturn i'), ten)).toBe(50)
    expect(work(around('let k = 0\ndo k++\nwhile (k < 3)\nreturn i'), ten)).toBe(50)
    expect(work(around('for (const k of [1, 2, 3]) k\nreturn i'), ten)).toBe(50)
  })

  it('counts each call of a function you wrote, such as one given to filter', () => {
    expect(work(around('[1, 2, 3].forEach((k) => k)\nreturn i'), ten)).toBe(50)
    expect(work(around('function twice(x) { return x * 2 }\nreturn twice(i)'), ten)).toBe(30)
    // An arrow that gives back an object.
    const made = createDsa(around('return [1].map(() => ({ at: i }))[0].at'), host, {
      count: MAX_WORK,
    })([7])
    expect(made.error).toBeNull()
    expect(made.output).toEqual([7])
  })

  it('counts what includes, indexOf and spreading walk through', () => {
    const list = 'const some = [1, 2, 3, 4]\n'
    expect(work(around(`${list}some.includes(i)\nreturn i`), ten)).toBe(20 + 40)
    expect(work(around(`${list}some.indexOf(i)\nreturn i`), ten)).toBe(20 + 40)
    expect(work(around(`${list}Math.max(...some)\nreturn i`), ten)).toBe(20 + 40)
  })

  it('counts what is done to a block, and how far down a tree it went', () => {
    // A look and a write for each value.
    expect(work(around('map.has(i)\nmap.set(i, true)\nreturn i', ['map']), ten)).toBe(40)
    // Values in order make a tree that is one long branch: 1 + 2 + … + 10.
    expect(work(around('bst.insert(i)\nreturn i', ['bst']), ten)).toBe(20 + 55)
    // Filled level by level, a binary tree goes nowhere to find the place.
    expect(work(around('tree.insert(i)\nreturn i', ['tree']), ten)).toBe(30)
  })

  it('counts nothing unless asked, and changes nothing by counting', () => {
    for (const id of ['sum', 'sort', 'total', 'twosum'] as const) {
      const plain = createDsa(example(id), host)()
      const counted = createDsa(example(id), host, { count: MAX_WORK })()
      expect(counted.output).toEqual(plain.output)
      expect(counted.steps).toEqual(plain.steps)
      expect(counted.work).toBeGreaterThan(0)
      expect(plain.work).toBe(0)
    }
  })

  it('still names the right line when the code is wrong', () => {
    const design = around('for (let k = 0; k < 2; k++)\n  [1].forEach((x) => x)\nmissing(i)')
    const result = createDsa(design, host, { count: MAX_WORK })([1])
    expect(result.error).toMatchObject({ block: 'code', line: 3 })
  })
})

describe('the values made up to measure with', () => {
  it('are numbers where Input holds numbers, the same every time', () => {
    const values = sampleValues(around('return i'), 100, 1)
    expect(values).toHaveLength(100)
    expect(values.every((value) => Number.isInteger(value) && (value as number) >= 1)).toBe(true)
    expect(values).toEqual(sampleValues(around('return i'), 100, 1))
    // Some come round again, as they would.
    expect(new Set(values).size).toBeLessThan(100)
  })

  it('are picked from the words Input holds, where it holds words', () => {
    const words = {
      ...around('return i'),
      blocks: [input('ant, bee'), ...around('').blocks.slice(1)],
    }
    expect(new Set(sampleValues(words, 50, 1))).toEqual(new Set(['ant', 'bee']))
  })
})

describe('how the steps grow', () => {
  const sizes = [10, 100, 1000]
  const measured = (design: DsaDesign) => costs(design, host, sizes, 1)

  it('is in step with the items for code that looks each one up once', () => {
    const result = measured(example('twosum'))
    expect(result.problem).toBeNull()
    expect(result.points.map((point) => point.items)).toEqual(sizes)
    expect(growth(result.points)).toMatch(/in step with the items, like O\(n\)/)
  })

  it('is with the square for code that looks through all it has seen', () => {
    const slow = around('for (const old of list) if (old === i) break\nlist.push(i)\nreturn i', [
      'list',
    ])
    const result = measured(slow)
    expect(growth(result.points)).toMatch(/like O\(n²\)/)
    expect(result.points.at(-1)!.steps).toBeGreaterThan(100_000)
  })

  it('measures every example at every size, trees too', () => {
    for (const id of exampleIds) {
      expect([id, costs(example(id), host).problem]).toEqual([id, null])
    }
  })

  it('says one step, not one steps', () => {
    expect(growth(costs(example('total'), host).points)).toMatch(/about 1 step for each/)
  })

  it('stops counting where it would take too long', () => {
    const awful = around('for (let a = 0; a < 20000; a++) {}\nreturn i')
    const result = costOf(awful, host, 1000, 1)
    expect(result).toMatchObject({ over: true, steps: MAX_WORK, problem: null })
    // Bigger sizes aren't tried once one is too big.
    expect(measured(awful).points.map((point) => !!point.over)).toEqual([false, true, true])
  })

  it('says what is wrong when the code fails on the made-up values', () => {
    const fails = around('if (i > 10) missing()\nreturn i')
    expect(costs(fails, host, sizes, 1).problem).toMatch(/^Code, line 1: ReferenceError/)
    const noEnds: DsaDesign = { blocks: [block('map', 'map')], wires: [] }
    expect(costs(noEnds, host, sizes, 1).problem).toMatch(/needs an Input and an Output/)
  })
})

describe('the values held, which is the space taken', () => {
  const sizes = [10, 100, 1000]
  const measured = (design: DsaDesign) => costs(design, host, sizes, 1).points

  it('stays the same for code that keeps one total', () => {
    const points = measured(example('total'))
    expect(points.map((point) => point.space)).toEqual([1, 1, 1])
    expect(spaceGrowth(points)).toMatch(/like O\(1\)/)
  })

  it('grows with the items for code that keeps them in a map', () => {
    const points = measured(example('twosum'))
    // The map, and the target it looks for. Values that come again share a key.
    expect(points.at(-1)!.space).toBeGreaterThan(500)
    expect(points.at(-1)!.space).toBeLessThanOrEqual(1001)
    expect(spaceGrowth(points)).toMatch(/in step with the items, like O\(n\)/)
  })

  it('counts neither what Input holds nor what reaches Output', () => {
    const points = measured(around('return i'))
    expect(points.map((point) => point.space)).toEqual([0, 0, 0])
    expect(spaceGrowth(points)).toBe('It keeps nothing of its own, like O(1).')
  })

  it('counts a queue at its fullest, though it is empty by the end', () => {
    const through: DsaDesign = {
      blocks: [input(), block('queue', 'queue'), block('output', 'output')],
      wires: [
        { from: 'input', to: 'queue' },
        { from: 'queue', to: 'output' },
      ],
    }
    expect(measured(through).map((point) => point.space)).toEqual(sizes)
  })

  it('sees what is put on a stack and taken off again within one run of the code', () => {
    const code = 'for (let k = 0; k < i; k++) stack.push(k)\nwhile (!stack.isEmpty()) stack.pop()'
    const design = around(code, ['stack'])
    const held = createDsa(design, host, { record: false, count: MAX_WORK })([50])
    expect(held.space).toBe(50)
  })

  it('counts lists of your own, lists in lists, and lists in a map', () => {
    const space = (code: string, over: Partial<Block> = {}, uses: BlockKind[] = []) =>
      createDsa(around(code, uses, over), host, { record: false, count: MAX_WORK })([1, 2, 3, 4])
        .space

    expect(space('kept.push(i)', { setting: 'kept = []' })).toBe(4)
    expect(space('kept.push([i, i])', { setting: 'kept = []' })).toBe(8)
    expect(space('kept.add(i)', { setting: 'kept = new Set()' })).toBe(4)
    expect(space("map.set('all', [...(map.get('all') ?? []), i])", {}, ['map'])).toBe(4)
    // The same list under two names is there once.
    expect(space('kept.push(i)\nagain = kept', { setting: 'kept = []' })).toBe(4)
  })

  it('is not measured where nothing is being counted', () => {
    expect(createDsa(example('sort'), host)().space).toBe(0)
  })
})
