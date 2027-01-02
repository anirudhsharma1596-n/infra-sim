// Time and space for each block, and for each thing code can do with one, as
// they are usually taught, with how this canvas counts them. A test runs each
// operation to check that the count agrees with what is said here.
import { tokenizer, type Token } from 'acorn'
import { helpers } from './source.ts'
import type { Block, BlockKind, DsaDesign } from './types.ts'

export interface Operation {
  /** As it is written, such as `push(value)`. */
  call: string
  method: string
  time: string
  /** Why, and what is counted. */
  how: string
}

export interface BlockCost {
  /** What it holds, as the items grow. */
  space: string
  /** Why. */
  how: string
  operations: Operation[]
}

const op = (call: string, time: string, how: string): Operation => ({
  call,
  method: call.replace(/[([].*$/, ''),
  time,
  how,
})

const ONE = 'Counted as 1 step.'
const atEnd = (call: string) => op(call, 'O(1)', `Added or taken at the end. ${ONE}`)
const search = (call: string) =>
  op(call, 'O(n)', 'Looks at one item after another. Counted as a step for each item.')

export const blockCosts: Record<BlockKind, BlockCost> = {
  input: {
    space: 'Not counted',
    how: 'The values are given to you, so they are not extra space. Each one sent is a step.',
    operations: [],
  },
  output: {
    space: 'Not counted',
    how: 'The answer itself is not extra space.',
    operations: [],
  },
  array: {
    space: 'O(n)',
    how: 'Holds every value it is given.',
    operations: [
      atEnd('push(value)'),
      atEnd('pop()'),
      op('shift()', 'O(n)', 'Every item behind moves along one. Counted as a step for each.'),
      op('unshift(value)', 'O(n)', 'Every item moves along to make room. Counted as a step each.'),
      search('includes(value)'),
      search('indexOf(value)'),
      op('sort()', 'O(n log n)', 'Counted as n × log₂ n steps, or each call of your compare.'),
    ],
  },
  queue: {
    space: 'O(n)',
    how: 'Holds what is waiting, at most every value.',
    operations: [
      op('push(value)', 'O(1)', `Joins the back. ${ONE}`),
      op('shift()', 'O(1)', `A real queue takes from the front at once. ${ONE}`),
      op('front', 'O(1)', `Looks at the next one out. ${ONE}`),
      op('peek()', 'O(1)', `Looks at the next one out. ${ONE}`),
      op('isEmpty()', 'O(1)', ONE),
    ],
  },
  stack: {
    space: 'O(n)',
    how: 'Holds what is waiting, at most every value.',
    operations: [
      op('push(value)', 'O(1)', `Goes on top. ${ONE}`),
      op('pop()', 'O(1)', `Takes the top one. ${ONE}`),
      op('top', 'O(1)', `Looks at the top one. ${ONE}`),
      op('peek()', 'O(1)', `Looks at the top one. ${ONE}`),
      op('isEmpty()', 'O(1)', ONE),
    ],
  },
  list: {
    space: 'O(n)',
    how: 'One link for each value.',
    operations: [
      op('push(value)', 'O(1)', `The list knows where its end is. ${ONE}`),
      op('pop()', 'O(1)', `Each link knows the one before. ${ONE}`),
      op('shift()', 'O(1)', `Only the first link changes. ${ONE}`),
      op('unshift(value)', 'O(1)', `Only the first link changes. ${ONE}`),
      search('includes(value)'),
      search('indexOf(value)'),
    ],
  },
  map: {
    space: 'O(n)',
    how: 'One entry for each different key.',
    operations: [
      op('set(key, value)', 'O(1)', `The key says where to put it. ${ONE}`),
      op('get(key)', 'O(1)', `The key says where to look. ${ONE}`),
      op('has(key)', 'O(1)', `The key says where to look. ${ONE}`),
      op('delete(key)', 'O(1)', `The key says where to look. ${ONE}`),
    ],
  },
  bst: {
    space: 'O(n)',
    how: 'One node for each value.',
    operations: [
      op(
        'insert(value)',
        'O(log n), O(n) worst',
        'Goes left or right down the tree, a step for each node passed. Sorted values make one long branch, which is the worst.',
      ),
    ],
  },
  tree: {
    space: 'O(n)',
    how: 'One node for each value.',
    operations: [op('insert(value)', 'O(1)', `The next free place, level by level. ${ONE}`)],
  },
  graph: {
    space: 'O(V)',
    how: 'seen holds each node once. The edges you typed are given to you.',
    operations: [
      op(
        'neighbors(node)',
        'O(d)',
        'd is how many neighbours the node has: a step for each, and one for asking.',
      ),
    ],
  },
  code: {
    space: 'Depends on your code',
    how: 'What you keep in variables and blocks. Hover over your code to see what each part costs.',
    operations: [],
  },
}

export interface Cost {
  time: string
  /** Extra space, where it takes any. */
  space?: string
  how: string
}

const walks: Cost = {
  time: 'O(n)',
  how: 'Goes through the list. Counted as a step for each item.',
}
const copies: Cost = {
  time: 'O(k)',
  space: 'O(k)',
  how: 'Copies k items, counted as k steps. A copy you don’t keep is not in the space measured.',
}
const calls: Cost = {
  time: 'O(n)',
  how: 'Calls your function for each item, counted as a step for each call.',
}
const makes: Cost = { ...calls, space: 'O(n)' }
const moves: Cost = {
  time: 'O(n)',
  how: 'Every item moves along one place. Counted as a step for each.',
}
const sorts: Cost = {
  time: 'O(n log n)',
  space: 'O(n)',
  how: 'Counted as n × log₂ n steps, or each call of your compare.',
}
const atOnce: Cost = { time: 'O(1)', how: 'Done at once. Not counted by itself.' }

const builtins: Record<string, Cost> = {
  includes: walks,
  indexOf: walks,
  lastIndexOf: walks,
  join: walks,
  reverse: walks,
  splice: walks,
  shift: moves,
  unshift: moves,
  slice: copies,
  concat: copies,
  flat: copies,
  toReversed: copies,
  sort: sorts,
  toSorted: sorts,
  forEach: calls,
  some: calls,
  every: calls,
  find: calls,
  findIndex: calls,
  reduce: calls,
  map: makes,
  filter: makes,
  push: atOnce,
  pop: atOnce,
  get: atOnce,
  set: atOnce,
  has: atOnce,
  add: atOnce,
  delete: atOnce,
  length: atOnce,
  size: atOnce,
}

const loop: Cost = {
  time: 'O(n) for n turns',
  how: 'One step each turn. A loop inside a loop over the same items is O(n²).',
}

const words: Record<string, Cost> = {
  for: loop,
  while: loop,
  do: loop,
  function: {
    time: 'One step each call',
    how: 'A function that calls itself costs a step every time it does.',
  },
  '...': {
    time: 'O(n)',
    space: 'O(n)',
    how: 'Copies every item, counted as a step each.',
  },
}

const own = (table: Record<string, Cost>, name: string) =>
  Object.hasOwn(table, name) ? table[name]! : null

/** What a built-in method of a list, map or set of your own costs. */
export const builtinCost = (name: string) => own(builtins, name)
/** What `for`, `while`, `function` or `...` costs. */
export const wordCost = (word: string) => own(words, word)

/** The names code can call, and what each one is. */
export type Named = Record<string, BlockKind | 'seen'>

export function namesIn(design: DsaDesign, block: Block): Named {
  const named: Named = {}
  for (const name of helpers[block.kind] ?? []) {
    named[name] = name === 'seen' ? 'seen' : block.kind
  }
  for (const wire of design.wires) {
    if (!wire.uses || wire.from !== block.id) continue
    const other = design.blocks.find((one) => one.id === wire.to)
    if (other) named[other.id] = other.kind
  }
  return named
}

/** What is said about one word of code. */
export interface Explained {
  from: number
  to: number
  title: string
  time?: string
  space?: string
  how: string
}

/** Code being typed may not read to the end. What comes before still does. */
function tokensOf(code: string) {
  const tokens: Token[] = []
  try {
    for (const token of tokenizer(code, { ecmaVersion: 'latest' })) tokens.push(token)
  } catch {
    // A string or comment that isn't closed yet.
  }
  return tokens
}

/** The ends of a list: a block has only those its own list of operations says. */
const ENDS = ['push', 'pop', 'shift', 'unshift']

/** Whether a block also has what lists and maps are born with. */
function alsoHas(kind: BlockKind, name: string) {
  if (kind === 'map') return name === 'size' || name in Map.prototype
  if (kind === 'bst' || kind === 'tree' || kind === 'graph') return false
  return !ENDS.includes(name) && (name === 'length' || name in Array.prototype)
}

const seenAlready = {
  space: 'O(V)',
  how: 'The nodes already met, each one once.',
}

/** What the word at this place in the code costs, if it is one with a cost. */
export function costAt(code: string, index: number, named: Named = {}): Explained | null {
  const tokens = tokensOf(code)
  const at = tokens.findIndex((token) => token.start <= index && index < token.end)
  const token = tokens[at]
  if (!token || ['string', 'template', 'regexp'].includes(token.type.label)) return null

  const text = (place: number) => {
    const found = tokens[place]
    return found ? code.slice(found.start, found.end) : ''
  }
  const dot = (place: number) => text(place) === '.' || text(place) === '?.'
  const known = (name: string) => (Object.hasOwn(named, name) ? named[name] : undefined)
  const word = text(at)
  const here = { from: token.start, to: token.end }

  if (!dot(at - 1)) {
    const kind = known(word)
    if (kind) {
      const { space, how } = kind === 'seen' ? seenAlready : blockCosts[kind]
      return { ...here, title: word, space, how }
    }
    const cost = wordCost(word === '=>' ? 'function' : word)
    return cost && { ...here, title: word, ...cost }
  }

  const owner = text(at - 2)
  // `seen` is also reached through its graph, as in graph.seen.add.
  const kind = !dot(at - 3)
    ? known(owner)
    : owner === 'seen' && known(text(at - 4)) === 'graph'
      ? 'seen'
      : undefined

  if (kind === 'seen' && word === 'add') {
    const how = 'Noted by value. Counted as 1 step.'
    return { ...here, title: `${owner}.add(node)`, time: 'O(1)', how }
  }
  if (kind && kind !== 'seen') {
    const operation = blockCosts[kind].operations.find((one) => one.method === word)
    if (operation) {
      const { call, time, how } = operation
      return { ...here, title: `${owner}.${call}`, time, how }
    }
    if (!alsoHas(kind, word)) return null
  }
  // A property that only happens to share a name with a method costs nothing.
  if (text(at + 1) !== '(' && word !== 'length' && word !== 'size') return null
  const cost = builtinCost(word)
  return cost && { ...here, title: `.${word}`, ...cost }
}
