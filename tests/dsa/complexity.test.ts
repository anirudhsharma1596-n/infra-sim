// What the hovers say about time must be what the Cost tab counts.
import { describe, expect, it } from 'vitest'
import { newBlock } from '../../src/dsa/engine/blocks.ts'
import {
  blockCosts,
  builtinCost,
  costAt,
  namesIn,
  type Named,
} from '../../src/dsa/engine/complexity.ts'
import { MAX_WORK } from '../../src/dsa/engine/cost.ts'
import { example } from '../../src/dsa/engine/examples.ts'
import { createDsa } from '../../src/dsa/engine/run.ts'
import {
  blockKinds,
  type Block,
  type BlockKind,
  type DsaDesign,
} from '../../src/dsa/engine/types.ts'
import { lineOf, loadBlock } from '../../src/sandbox/compile.ts'

const host = { load: loadBlock, lineOf }

const block = (id: string, kind: BlockKind, over: Partial<Block> = {}): Block => ({
  ...newBlock(id, kind, { x: 0, y: 0 }),
  ...over,
})

/** The steps for one value, by a Code block that may use one data block. */
function steps(code: string, value: number, uses?: BlockKind, setting = '') {
  const design: DsaDesign = {
    blocks: [
      block('input', 'input'),
      block('code', 'code', { code, setting: '' }),
      block('output', 'output'),
      ...(uses ? [block(uses, uses, { code: '', setting })] : []),
    ],
    wires: [
      { from: 'input', to: 'code' },
      ...(uses ? [{ from: 'code', to: uses, uses: true }] : []),
    ],
  }
  const result = createDsa(design, host, { record: false, count: MAX_WORK })([value])
  expect(result.error).toBeNull()
  return result.work
}

/** What `then` costs once `fill` has put this many values in. */
const costOfOne = (fill: string, then: string, items: number, uses?: BlockKind) => {
  const filled = `for (let k = 0; k < i; k++) { ${fill} }\n`
  return steps(filled + then, items, uses) - steps(filled, items, uses)
}

/** A line of code for each operation the hovers list. */
const tried: Partial<Record<BlockKind, { fill: string; of: Record<string, string> }>> = {
  array: {
    fill: 'array.push(k)',
    of: {
      push: 'array.push(1)',
      pop: 'array.pop()',
      shift: 'array.shift()',
      unshift: 'array.unshift(1)',
      includes: 'array.includes(-1)',
      indexOf: 'array.indexOf(-1)',
      sort: 'array.sort()',
    },
  },
  queue: {
    fill: 'queue.push(k)',
    of: {
      push: 'queue.push(1)',
      shift: 'queue.shift()',
      front: 'queue.front',
      peek: 'queue.peek()',
      isEmpty: 'queue.isEmpty()',
    },
  },
  stack: {
    fill: 'stack.push(k)',
    of: {
      push: 'stack.push(1)',
      pop: 'stack.pop()',
      top: 'stack.top',
      peek: 'stack.peek()',
      isEmpty: 'stack.isEmpty()',
    },
  },
  list: {
    fill: 'list.push(k)',
    of: {
      push: 'list.push(1)',
      pop: 'list.pop()',
      shift: 'list.shift()',
      unshift: 'list.unshift(1)',
      includes: 'list.includes(-1)',
      indexOf: 'list.indexOf(-1)',
    },
  },
  map: {
    fill: 'map.set(k, 1)',
    of: { set: 'map.set(-1, 1)', get: 'map.get(1)', has: 'map.has(1)', delete: 'map.delete(1)' },
  },
  // Values in order, which is the worst there is for a BST.
  bst: { fill: 'bst.insert(k)', of: { insert: 'bst.insert(1000)' } },
  tree: { fill: 'tree.insert(k)', of: { insert: 'tree.insert(1)' } },
}

describe('what each block says it costs', () => {
  it('has an entry for every kind of block', () => {
    for (const kind of blockKinds) {
      expect(blockCosts[kind].space, kind).toBeTruthy()
      expect(blockCosts[kind].how, kind).toBeTruthy()
    }
  })

  for (const [kind, { fill, of }] of Object.entries(tried)) {
    it(`counts for ${kind} what its hover says`, () => {
      const listed = blockCosts[kind as BlockKind].operations.map((item) => item.method)
      expect(listed.sort()).toEqual(Object.keys(of).sort())

      for (const operation of blockCosts[kind as BlockKind].operations) {
        const line = of[operation.method]!
        const small = costOfOne(fill, line, 16, kind as BlockKind)
        const big = costOfOne(fill, line, 128, kind as BlockKind)
        // "O(log n), O(n) worst" is tried at its worst.
        const grows = /O\(n/.test(operation.time)
        const told = `${kind}.${operation.method}: ${small} then ${big} steps, said ${operation.time}`
        if (grows) expect(big, told).toBeGreaterThan(small * 5)
        else expect(big, told).toBe(small)
      }
    })
  }

  it('counts a graph by the neighbours it hands over', () => {
    const star = (count: number) => Array.from({ length: count }, (_, k) => `0-${k + 1}`).join(', ')
    const few = steps('graph.neighbors(0)', 0, 'graph', star(4))
    const many = steps('graph.neighbors(0)', 0, 'graph', star(40))
    expect(many - few).toBe(36)
  })
})

describe('what built-ins in your own code are said to cost', () => {
  const grows: Record<string, string> = {
    includes: 'a.includes(-1)',
    indexOf: 'a.indexOf(-1)',
    lastIndexOf: 'a.lastIndexOf(-1)',
    join: 'a.join()',
    reverse: 'a.reverse()',
    splice: 'a.splice(0, 1)',
    slice: 'a.slice()',
    concat: 'a.concat([1])',
    flat: 'a.flat()',
    sort: 'a.sort()',
    shift: 'a.shift()',
    unshift: 'a.unshift(1)',
    forEach: 'a.forEach((x) => x)',
    map: 'a.map((x) => x)',
    filter: 'a.filter((x) => x)',
  }

  it('grows with the list where it says O(n)', () => {
    const fill = 'a.push(k)'
    const withList = (line: string, items: number) => {
      const filled = `const a = []\nfor (let k = 0; k < i; k++) { ${fill} }\n`
      return steps(filled + line, items) - steps(filled, items)
    }
    for (const [name, line] of Object.entries(grows)) {
      expect(builtinCost(name)?.time, name).toMatch(/O\((n|k)/)
      expect(withList(line, 128), name).toBeGreaterThan(withList(line, 16) * 5)
    }
    for (const line of ['a.push(1)', 'a.pop()', 'a.length']) {
      expect(withList(line, 128), line).toBe(withList(line, 16))
    }
    expect(builtinCost('push')?.time).toBe('O(1)')
    expect(builtinCost('nothing')).toBeNull()
  })
})

describe('what pointing at a word in the code says', () => {
  /** Points at the first letter of `word`, as it is first found in the code. */
  const at = (code: string, word: string, named: Named = {}) =>
    costAt(code, code.indexOf(word), named)

  it('knows what a used block can do', () => {
    const code = 'if (map.has(i)) return map.get(i)'
    expect(at(code, 'has', { map: 'map' })).toMatchObject({
      title: 'map.has(key)',
      time: 'O(1)',
      from: code.indexOf('has'),
      to: code.indexOf('has') + 3,
    })
    expect(at(code, 'map', { map: 'map' })).toMatchObject({ title: 'map', space: 'O(n)' })
    expect(at(code, 'map', { map: 'map' })!.time).toBeUndefined()
    expect(at('queue.front', 'front', { queue: 'queue' })!.title).toBe('queue.front')
    expect(at('bst2.insert(i)', 'insert', { bst2: 'bst' })!.time).toBe('O(log n), O(n) worst')
    expect(at('graph.neighbors(i)', 'neighbors', { graph: 'graph' })!.time).toBe('O(d)')
  })

  it('knows the nodes a graph has seen, by either name', () => {
    expect(at('seen.add(n)', 'add', { seen: 'seen' })!.how).toMatch(/1 step/)
    expect(at('graph.seen.add(n)', 'add', { graph: 'graph' })!.how).toMatch(/1 step/)
    expect(at('seen.has(n)', 'has', { seen: 'seen' })!.how).toMatch(/Not counted/)
  })

  it('knows loops, functions, copies and built-ins in your own code', () => {
    expect(at('for (const x of kept) {}', 'for')!.time).toBe('O(n) for n turns')
    expect(at('while (more) {}', 'while')!.time).toBe('O(n) for n turns')
    expect(at('const a = [...kept]', '...')).toMatchObject({ time: 'O(n)', space: 'O(n)' })
    expect(at('kept.includes(i)', 'includes')).toMatchObject({ title: '.includes', time: 'O(n)' })
    expect(at('a.map((x) => x)', 'map', { map: 'map' })).toMatchObject({ space: 'O(n)' })
    expect(at('a.map((x) => x)', '=>')!.time).toBe('One step each call')
    expect(at('map.forEach(f)', 'forEach', { map: 'map' })!.title).toBe('.forEach')
  })

  it('says nothing about what it does not know', () => {
    const quiet: [string, string, Named?][] = [
      ['return i', 'return'],
      ['node.value', 'value'],
      ['const size = 1', 'size'],
      ['stack.size', 'size', { stack: 'stack' }],
      ['queue.unshift(1)', 'unshift', { queue: 'queue' }],
      ['bst.sort()', 'sort', { bst: 'bst' }],
      ['// for each map.get', 'for'],
      ['// for each map.get', 'get', { map: 'map' }],
      ["const s = 'map.get'", 'get', { map: 'map' }],
      ['const s = `for`', 'for'],
    ]
    for (const [code, word, named] of quiet) expect(at(code, word, named), code).toBeNull()
    expect(costAt('map.get(1)', 100, { map: 'map' })).toBeNull()
  })

  it('still answers while a line is half typed', () => {
    expect(at("map.get(i) + 'ab", 'get', { map: 'map' })!.time).toBe('O(1)')
  })

  it('finds the names a block’s code can call', () => {
    const design = example('twosum')
    const byKind = (kind: BlockKind) => design.blocks.find((other) => other.kind === kind)!
    expect(namesIn(design, byKind('code'))).toEqual({ map: 'map' })
    expect(namesIn(design, byKind('map'))).toEqual({ map: 'map' })
    const graph = example('bfs')
    const own = graph.blocks.find((other) => other.kind === 'graph')!
    expect(namesIn(graph, own)).toEqual({ graph: 'graph', seen: 'seen' })
  })
})
