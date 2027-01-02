// What each kind of block is, and what a new one starts with.
import type { Block, BlockKind } from './types.ts'

interface BlockType {
  label: string
  help: string
  /** What runs when a value arrives. Blocks without it run no code. */
  code: string
  /** The one thing typed into the block, if it has one. */
  setting?: { label: string; value: string }
}

export const blockTypes: Record<BlockKind, BlockType> = {
  input: {
    label: 'Input',
    help: 'Data starts here. It sends its values out one at a time.',
    code: '',
    setting: { label: 'Values, separated by commas', value: '5, 3, 5, 8' },
  },
  output: { label: 'Output', help: 'The answer. It keeps everything that reaches it.', code: '' },
  array: {
    label: 'Array',
    help: 'Keeps what arrives, then sends it on in the same order.',
    code: 'array.push(i)',
  },
  queue: {
    label: 'Queue',
    help: 'First in, first out. It collects what arrives, then sends from the front. queue.front is the next one out.',
    code: 'queue.push(i)',
  },
  stack: {
    label: 'Stack',
    help: 'Last in, first out. It collects what arrives, then sends from the top. stack.top is the value on top.',
    code: 'stack.push(i)',
  },
  list: {
    label: 'Linked list',
    help: 'Adds each value to the end, then passes it on.',
    code: 'list.push(i)\nreturn i',
  },
  map: {
    label: 'Map',
    help: 'Counts how often each value arrives.',
    code: 'map.set(i, (map.get(i) || 0) + 1)\nreturn i',
  },
  bst: {
    label: 'BST',
    help: 'Smaller goes left. After the input ends, it sends its values in sorted order.',
    code: 'bst.insert(i)',
  },
  tree: {
    label: 'Binary tree',
    help: 'Fills level by level. After the input ends, it sends its values in in-order.',
    code: 'tree.insert(i)',
  },
  graph: {
    label: 'Graph',
    help: 'Receives a node and sends out its new neighbours.',
    code: `seen.add(i)
const next = graph.neighbors(i).filter((n) => !seen.has(n))
next.forEach((n) => seen.add(n))
return next`,
    setting: { label: 'Edges, such as A-B, A-C', value: 'A-B, A-C, B-D, C-D, C-E' },
  },
  code: {
    label: 'Code',
    help: 'Your own logic. return sends a value on. Return nothing to stop it here. To call a Map or another data block, drag the uses dot to it.',
    code: 'sum = sum + i\nreturn i',
    setting: { label: 'Starting values', value: 'sum = 0' },
  },
}

export const hasIn = (kind: BlockKind) => kind !== 'input'
export const hasOut = (kind: BlockKind) => kind !== 'output'
export const hasCode = (kind: BlockKind) => blockTypes[kind].code !== ''
/** A data structure: what a Code block can use. */
export const isData = (kind: BlockKind) => kind !== 'input' && kind !== 'output' && kind !== 'code'

export const newBlock = (id: string, kind: BlockKind, at: { x: number; y: number }): Block => ({
  id,
  kind,
  x: at.x,
  y: at.y,
  code: blockTypes[kind].code,
  atEnd: '',
  setting: blockTypes[kind].setting?.value ?? '',
})
