// The DSA canvas: what is on it, and what a run records.
import type { Costs } from './cost.ts'

export const blockKinds = [
  'input',
  'output',
  'array',
  'queue',
  'stack',
  'list',
  'map',
  'bst',
  'tree',
  'graph',
  'code',
] as const
export type BlockKind = (typeof blockKinds)[number]

export interface Block {
  /** Readable, such as `queue2`. */
  id: string
  kind: BlockKind
  /** The middle of its top edge, so a box that grows stays under its wires. */
  x: number
  y: number
  /** Runs each time a value `i` arrives. Input and Output have none. */
  code: string
  /** Code blocks: runs once, after the last value. */
  atEnd: string
  /** Input's values, Graph's edges, or a Code block's starting values. */
  setting: string
}

export interface Wire {
  from: string
  to: string
  /** A Code block calling a data block. No values travel along it. */
  uses?: boolean
}

/** Values to put into Input, and what should then reach Output, in order. */
export interface TestCase {
  input: string
  expect: string
}

export interface DsaDesign {
  blocks: Block[]
  wires: Wire[]
  tests?: TestCase[]
  /** What it was last saved as, for use as a component. */
  name?: string
}

/** A canvas saved to be used on an infra canvas. */
export type DsaComponent = DsaDesign & { name: string }

export interface TreeNode {
  value: string
  left: number | null
  right: number | null
}

/** What a block holds, as text ready to show. */
export interface BlockState {
  items: string[]
  /** Input and Array: how many of the items have been sent on. */
  sent: number
  /** Map. */
  entries: [string, string][]
  /** BST and binary tree. The first node is the root. */
  tree: TreeNode[]
  /** Graph. */
  seen: string[]
  vars: [string, string][]
}

/** A block that the running code may call, and what it did to it. */
export interface Used {
  block: string
  ops: string[]
  fresh: string[]
  state: BlockState
}

/** One value going along one wire, and what the block at the end did with it. */
export interface Move {
  kind: 'move'
  from: string
  to: string
  value: string
  ops: string[]
  /** What was just added: item positions, tree nodes, map keys or seen nodes. */
  fresh: string[]
  /** The sender, once it had let the value go. */
  source: BlockState
  target: BlockState
  used: Used[]
}

/** A code block's "At the end" running. */
export interface End {
  kind: 'end'
  block: string
  ops: string[]
  state: BlockState
  used: Used[]
}

export type Step = Move | End

export interface DsaError {
  block: string
  message: string
  line: number | null
  /** It happened in "At the end". */
  atEnd: boolean
  /** It happened in the starting values. */
  starting?: boolean
}

/** What the sandbox is asked to run. */
export interface DsaJob {
  kind: 'dsa'
  /** Never set: the canvas takes JavaScript only. */
  language?: never
  seed: number
  design: DsaDesign
  /** Run the design's test cases, not the canvas as it is. */
  test?: boolean
  /** Count the steps it takes at several sizes, instead. */
  measure?: boolean
}

export interface TestResult {
  passed: boolean
  /** What reached Output. */
  got: string[]
  error: DsaError | null
  stopped: boolean
}

export interface DsaResult {
  steps: Step[]
  error: DsaError | null
  /** It would have gone on for ever, or nearly. */
  stopped: boolean
  /** One for each test case, when they were what was run. */
  tests?: TestResult[]
  /** The steps at each size, when they were what was measured. */
  cost?: Costs
}
