// Turns a block's code into the source of one function that the sandbox can
// evaluate. It reads the code properly (never as text) to find the variables the
// block keeps, to add the notes that show a sum being worked out and, when steps
// are being counted, to add the counting. Nothing here runs any code.
import { parse } from 'acorn'
import type { Block, BlockKind } from './types.ts'

export type Part = 'start' | 'each' | 'end'

export interface BlockSource {
  source: string
  /** Where in the source the learner's text is, to give errors their line. */
  lines: Record<Part, { first: number; count: number }>
}

/** Code that can't be read. */
export class CodeProblem extends Error {
  part: Part
  line: number

  constructor(message: string, part: Part, line: number) {
    super(message)
    this.name = 'SyntaxError'
    this.part = part
    this.line = line
  }
}

interface Node {
  type: string
  start: number
  end: number
  [key: string]: unknown
}

/** What each kind of block hands to its code, besides `i`. */
export const helpers: Partial<Record<BlockKind, string[]>> = {
  array: ['array'],
  queue: ['queue'],
  stack: ['stack'],
  list: ['list'],
  map: ['map'],
  bst: ['bst'],
  tree: ['tree'],
  graph: ['graph', 'seen'],
}

const STRICT = "'use strict';"
/** A sum longer than this is not spelled out. */
const LONGEST_SUM = 40
const SPELLED = ['=', '+=', '-=', '*=', '/=', '%=', '**=']
const LOOSE = [
  'BinaryExpression',
  'LogicalExpression',
  'ConditionalExpression',
  'AssignmentExpression',
  'SequenceExpression',
]

const isNode = (value: unknown): value is Node =>
  typeof value === 'object' && value !== null && typeof (value as Node).type === 'string'

const childrenOf = (node: Node): Node[] =>
  Object.values(node).flatMap((value) =>
    Array.isArray(value) ? value.filter(isNode) : isNode(value) ? [value] : [],
  )

const isFunction = (node: Node) =>
  node.type === 'FunctionDeclaration' ||
  node.type === 'FunctionExpression' ||
  node.type === 'ArrowFunctionExpression'

/** The names a declaration or the left of `=` binds, through any destructuring. */
function namesIn(pattern: Node | null): string[] {
  if (!pattern) return []
  if (pattern.type === 'Identifier') return [pattern.name as string]
  if (pattern.type === 'ArrayPattern') return (pattern.elements as (Node | null)[]).flatMap(namesIn)
  if (pattern.type === 'ObjectPattern') {
    return (pattern.properties as Node[]).flatMap((property) =>
      namesIn((property.type === 'RestElement' ? property.argument : property.value) as Node),
    )
  }
  if (pattern.type === 'RestElement') return namesIn(pattern.argument as Node)
  if (pattern.type === 'AssignmentPattern') return namesIn(pattern.left as Node)
  return []
}

const declaredBy = (declaration: Node): string[] =>
  (declaration.declarations as Node[]).flatMap((item) => namesIn(item.id as Node))

/** What these statements declare for the block they are in. */
const declaredIn = (statements: Node[]): string[] =>
  statements.flatMap((statement) => {
    if (statement.type === 'VariableDeclaration') return declaredBy(statement)
    if (statement.type === 'FunctionDeclaration' || statement.type === 'ClassDeclaration') {
      return namesIn(statement.id as Node)
    }
    return []
  })

/** `var`s, which belong to the whole function wherever they are written. */
const varsIn = (node: Node): string[] =>
  childrenOf(node).flatMap((child) => {
    if (isFunction(child)) return []
    const own = child.type === 'VariableDeclaration' && child.kind === 'var'
    return [...(own ? declaredBy(child) : []), ...varsIn(child)]
  })

function scopeOf(node: Node): string[] {
  if (isFunction(node)) {
    const body = node.body as Node
    return [
      ...(node.params as Node[]).flatMap(namesIn),
      ...namesIn((node.id ?? null) as Node | null),
      ...varsIn(body),
      ...(body.type === 'BlockStatement' ? declaredIn(body.body as Node[]) : []),
    ]
  }
  if (node.type === 'Program') return [...varsIn(node), ...declaredIn(node.body as Node[])]
  if (node.type === 'BlockStatement') return declaredIn(node.body as Node[])
  if (node.type === 'SwitchStatement') {
    return declaredIn((node.cases as Node[]).flatMap((item) => item.consequent as Node[]))
  }
  if (node.type.startsWith('For')) {
    const head = (node.init ?? node.left) as Node | null
    return head?.type === 'VariableDeclaration' ? declaredBy(head) : []
  }
  if (node.type === 'CatchClause') return namesIn(node.param as Node | null)
  return []
}

/** Visits every node, knowing which names are declared where it is. */
function walk(
  node: Node,
  visit: (node: Node, declared: ReadonlySet<string>) => void,
  outer: ReadonlySet<string> = new Set(),
) {
  const declared = new Set([...outer, ...scopeOf(node)])
  visit(node, declared)
  for (const child of childrenOf(node)) walk(child, visit, declared)
}

/** Names the code gives a value to without declaring them: the block keeps those. */
function assigned(program: Node): string[] {
  const found: string[] = []
  walk(program, (node, declared) => {
    let target: Node | null = null
    if (node.type === 'AssignmentExpression') target = node.left as Node
    else if (node.type === 'UpdateExpression') target = node.argument as Node
    else if (node.type === 'ForInStatement' || node.type === 'ForOfStatement') {
      const left = node.left as Node
      if (left.type !== 'VariableDeclaration') target = left
    }
    found.push(...namesIn(target).filter((name) => !declared.has(name)))
  })
  return found
}

function read(text: string, part: Part): { program: Node; code: string } {
  const code = STRICT + text
  try {
    const program = parse(code, {
      ecmaVersion: 'latest',
      allowReturnOutsideFunction: part !== 'start',
      locations: true,
    })
    return { program: program as unknown as Node, code }
  } catch (error) {
    const { message, loc } = error as SyntaxError & { loc: { line: number } }
    throw new CodeProblem(message.replace(/ \(\d+:\d+\)$/, ''), part, loc.line)
  }
}

/** The right of a sum as pieces of text and names to look up, or null. */
function piecesOf(
  value: Node,
  code: string,
  known: ReadonlySet<string>,
): (string | { name: string })[] | null {
  if (value.end - value.start > LONGEST_SUM) return null
  const names: Node[] = []
  let plain = true
  const look = (node: Node, parent: Node | null) => {
    if (isFunction(node) || node.type === 'ClassExpression' || node.type === 'ObjectExpression') {
      plain = false
    }
    if (node.type === 'Identifier' && known.has(node.name as string)) {
      const property =
        parent?.type === 'MemberExpression' && parent.property === node && !parent.computed
      const called =
        (parent?.type === 'CallExpression' || parent?.type === 'NewExpression') &&
        parent.callee === node
      if (!property && !called) names.push(node)
    }
    for (const child of childrenOf(node)) look(child, node)
  }
  look(value, null)
  if (!plain) return null

  const pieces: (string | { name: string })[] = []
  let from = value.start
  for (const name of names.sort((a, b) => a.start - b.start)) {
    pieces.push(code.slice(from, name.start).replace(/\s+/g, ' '), { name: name.name as string })
    from = name.end
  }
  pieces.push(code.slice(from, value.end).replace(/\s+/g, ' '))
  return pieces.filter((piece) => piece !== '')
}

/** Text to put into the code, without adding a line. */
interface Insert {
  at: number
  text: string
  /** Closes a wrap, rather than opening one. */
  close?: boolean
  /** How deep the node is that it belongs to, for wraps that meet in one place. */
  depth: number
  /** A counting wrap goes outside a note about the same node. */
  counts?: boolean
}

function depths(node: Node, depth = 0, into = new Map<Node, number>()) {
  into.set(node, depth)
  for (const child of childrenOf(node)) depths(child, depth + 1, into)
  return into
}

/**
 * Where wraps meet, the inner one closes first and then the outer one opens
 * first, so that each stays round what it was put round.
 */
function splice(code: string, inserts: Insert[]) {
  const rank = (item: Insert) =>
    item.close ? [0, -item.depth, +!!item.counts] : [1, item.depth, +!item.counts]
  const sorted = [...inserts].sort((a, b) => {
    if (a.at !== b.at) return a.at - b.at
    const [x, y] = [rank(a), rank(b)]
    return x[0]! - y[0]! || x[1]! - y[1]! || x[2]! - y[2]!
  })
  let out = ''
  let from = 0
  for (const { at, text } of sorted) {
    out += code.slice(from, at) + text
    from = at
  }
  return out + code.slice(from)
}

const LOOPS = [
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
  'WhileStatement',
  'DoWhileStatement',
]
/** These look along a whole list, or shift it. */
const WALKS_ITS_LIST = ['includes', 'indexOf', 'lastIndexOf', 'join', 'reverse', 'splice']
/** These move every item along one place, on a list that isn't a queue. */
const SHIFTS = ['shift', 'unshift']
/** These copy what they give back. */
const WALKS_ITS_ANSWER = ['slice', 'concat', 'flat', 'toReversed']
const SORTS = ['sort', 'toSorted']

/** Whether any part of `a?.b` is in here. Wrapping such a thing would break it. */
const optional = (node: Node): boolean => node.optional === true || childrenOf(node).some(optional)

/**
 * The counting: a step for each turn of a loop and each call of a function
 * written here, and one for each item a built-in walks past.
 */
function counting(program: Node): Insert[] {
  const inserts: Insert[] = []
  const depth = depths(program)
  const wrap = (node: Node, before: string, after: string) => {
    const at = depth.get(node)!
    inserts.push({ at: node.start, text: before, depth: at, counts: true })
    inserts.push({ at: node.end, text: after, depth: at, counts: true, close: true })
  }
  const look = (node: Node, chained: boolean) => {
    if (LOOPS.includes(node.type)) wrap(node.body as Node, '{__step();', '}')
    if (isFunction(node)) {
      const body = node.body as Node
      if (body.type !== 'BlockStatement') wrap(body, '(__step(), ', ')')
      else {
        inserts.push({
          at: body.start + 1,
          text: '__step();',
          depth: depth.get(body)!,
          counts: true,
        })
      }
    }
    if (node.type === 'SpreadElement') wrap(node.argument as Node, '__walk((', '))')
    const callee = node.type === 'CallExpression' ? (node.callee as Node) : null
    if (callee?.type === 'MemberExpression' && !callee.computed && !chained) {
      const name = (callee.property as Node).name as string
      const object = callee.object as Node
      const wrappable = object.type !== 'Super' && !optional(object)
      const sorting = SORTS.includes(name) && (node.arguments as Node[]).length === 0
      if (wrappable && WALKS_ITS_LIST.includes(name)) wrap(object, '__walk((', '))')
      if (wrappable && sorting) wrap(object, '__sort((', '))')
      if (wrappable && SHIFTS.includes(name)) wrap(object, '__shift((', '))')
      if (WALKS_ITS_ANSWER.includes(name) && !optional(node)) wrap(node, '__walk((', '))')
    }
    for (const child of childrenOf(node)) look(child, chained || node.type === 'ChainExpression')
  }
  look(program, false)
  return inserts
}

/** Puts a note round each line such as `sum = sum + i`, so it can be shown. */
function annotations(program: Node, code: string, known: ReadonlySet<string>): Insert[] {
  const inserts: Insert[] = []
  const depth = depths(program)
  walk(program, (node) => {
    if (node.type !== 'ExpressionStatement') return
    const expression = node.expression as Node
    let name: string
    let pieces: (string | { name: string })[] | null = null
    if (expression.type === 'AssignmentExpression') {
      const left = expression.left as Node
      const right = expression.right as Node
      const operator = expression.operator as string
      if (left.type !== 'Identifier') return
      name = left.name as string
      const value = SPELLED.includes(operator) ? piecesOf(right, code, known) : null
      if (value && operator === '=') pieces = value
      else if (value) {
        const loose = LOOSE.includes(right.type)
        pieces = [
          { name },
          ` ${operator.slice(0, -1)} `,
          ...(loose ? ['('] : []),
          ...value,
          ...(loose ? [')'] : []),
        ]
      }
    } else if (expression.type === 'UpdateExpression') {
      const argument = expression.argument as Node
      if (argument.type !== 'Identifier') return
      name = argument.name as string
      pieces = [{ name }, expression.operator === '++' ? ' + 1' : ' - 1']
    } else return

    const sum = pieces
      ? `__join([${pieces
          .map((piece) =>
            typeof piece === 'string' ? JSON.stringify(piece) : `() => ${piece.name}`,
          )
          .join()}])`
      : 'null'
    const at = depth.get(node)!
    inserts.push({ at: node.start, text: `{const __sum = ${sum};`, depth: at })
    inserts.push({
      at: node.end,
      text: `;__note(${JSON.stringify(name)}, __sum, () => ${name})}`,
      depth: at,
      close: true,
    })
  })
  return inserts
}

/**
 * The block's code as a function of the helpers, giving back what runs for each
 * value, what runs at the end, and a way to read the variables. With `count`,
 * the code also says how many steps it takes.
 */
export function sourceOf(block: Block, used: string[] = [], count = false): BlockSource {
  const start = read(block.setting && block.kind === 'code' ? block.setting : '', 'start')
  const each = read(block.code, 'each')
  const end = read(block.kind === 'code' ? block.atEnd : '', 'end')

  // The block's own helpers, and the blocks it uses, each by its id.
  const own = [...(helpers[block.kind] ?? []), ...used]
  const counters = ['__step', '__walk', '__sort', '__shift']
  const engine = ['__join', '__note', ...(count ? counters : [])]
  const kept = new Set(['i', 'arguments', 'eval', '__api', ...engine, ...own])
  const declaredAtStart = declaredIn(start.program.body as Node[])
  const variables = [
    ...new Set([start, each, end].flatMap((part) => assigned(part.program))),
  ].filter((name) => !kept.has(name) && !declaredAtStart.includes(name))
  const shown = [...new Set([...declaredAtStart, ...variables])]

  const counted = (program: Node) => (count ? counting(program) : [])
  const annotated = (part: { program: Node; code: string }) => {
    const local: string[] = []
    walk(part.program, (node) => local.push(...scopeOf(node)))
    const notes = annotations(part.program, part.code, new Set(['i', ...shown, ...local]))
    return splice(part.code, [...notes, ...counted(part.program)]).slice(STRICT.length)
  }

  const lines = [
    `(function (__api) {'use strict';const {${[...own, ...engine].join()}} = __api;${
      variables.length ? `let ${variables.map((name) => `${name} = 0`).join()};` : ''
    }`,
    splice(start.code, counted(start.program)).slice(STRICT.length),
    ';return {',
    'each: function (i) {',
    annotated(each),
    '},',
    'end: function () {',
    annotated(end),
    '},',
    `read: function () { return [${shown
      .map((name) => `[${JSON.stringify(name)}, ${name}]`)
      .join()}] } } })`,
  ]
  const placeOf = (at: number) => ({
    first: lines.slice(0, at).join('\n').split('\n').length + 1,
    count: lines[at]!.split('\n').length,
  })

  return {
    source: lines.join('\n'),
    lines: { start: placeOf(1), each: placeOf(4), end: placeOf(7) },
  }
}
