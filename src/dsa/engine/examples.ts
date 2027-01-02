// Ready-made designs: the three from dsa.md, and one that gives a single answer.
import { newBlock } from './blocks.ts'
import type { Block, BlockKind, DsaDesign, TestCase, Wire } from './types.ts'

export const exampleIds = ['sum', 'bfs', 'sort', 'total', 'twosum'] as const
export type ExampleId = (typeof exampleIds)[number]

export const exampleLabels: Record<ExampleId, string> = {
  sum: 'Sum: queue, code, map and list',
  bfs: 'Graph search with a queue',
  sort: 'Sort with a BST',
  total: 'Total: one answer at the end',
  twosum: 'Two sum: code that uses a map',
}

const at = (kind: BlockKind, x: number, y: number, over: Partial<Block> = {}): Block => ({
  ...newBlock(kind, kind, { x, y }),
  ...over,
})

const wires = (...pairs: [string, string][]): Wire[] => pairs.map(([from, to]) => ({ from, to }))

const tests = (...cases: [string, string][]): TestCase[] =>
  cases.map(([input, expect]) => ({ input, expect }))

const TWO_SUM = `const need = target - i
if (map.has(need)) return [need, i]
map.set(i, true)`

const examples: Record<ExampleId, () => DsaDesign> = {
  sum: () => ({
    blocks: [
      at('input', 0, 0),
      at('queue', 0, 160),
      at('code', 0, 320),
      at('map', 300, 0),
      at('list', 300, 170),
      at('output', 300, 330),
    ],
    wires: wires(
      ['input', 'queue'],
      ['queue', 'code'],
      ['code', 'map'],
      ['map', 'list'],
      ['list', 'output'],
    ),
  }),
  bfs: () => ({
    blocks: [
      at('input', 150, 0, { setting: 'A' }),
      at('queue', 150, 150),
      at('list', 0, 330),
      at('graph', 320, 330),
      at('output', 0, 500),
    ],
    wires: wires(
      ['input', 'queue'],
      ['queue', 'graph'],
      ['graph', 'queue'],
      ['queue', 'list'],
      ['list', 'output'],
    ),
    tests: tests(['A', 'A, B, C, D, E'], ['E', 'E, C, A, D, B']),
  }),
  sort: () => ({
    blocks: [
      at('input', 0, 0, { setting: '50, 30, 70, 20, 40' }),
      at('bst', 0, 150),
      at('list', 0, 390),
      at('output', 0, 570),
    ],
    wires: wires(['input', 'bst'], ['bst', 'list'], ['list', 'output']),
    tests: tests(
      ['50, 30, 70, 20, 40', '20, 30, 40, 50, 70'],
      ['3, 1, 2', '1, 2, 3'],
      ['2, 2, 1', '1, 2, 2'],
    ),
  }),
  total: () => ({
    blocks: [
      at('input', 0, 0),
      at('code', 0, 160, { code: 'sum = sum + i', atEnd: 'return sum' }),
      at('output', 0, 360),
    ],
    wires: wires(['input', 'code'], ['code', 'output']),
    tests: tests(['5, 3, 5, 8', '21'], ['1, 2, 3', '6'], ['10', '10']),
  }),
  twosum: () => ({
    blocks: [
      at('input', 0, 0, { setting: '2, 7, 11, 15' }),
      at('code', 0, 170, { code: TWO_SUM, setting: 'target = 9' }),
      at('output', 0, 420),
      at('map', 380, 180),
    ],
    wires: [
      ...wires(['input', 'code'], ['code', 'output']),
      { from: 'code', to: 'map', uses: true },
    ],
    tests: tests(
      ['2, 7, 11, 15', '2, 7'],
      ['8, 3, 1', '8, 1'],
      ['4, 6, 5', '4, 5'],
      ['1, 2, 3', ''],
    ),
  }),
}

export const example = (id: ExampleId): DsaDesign => examples[id]()
