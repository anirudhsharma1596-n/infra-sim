// The menu of blocks, and each block's picture. The colours are the same four
// the menus of boxes use.
import {
  IconArrowsRight,
  IconBinaryTree,
  IconBinaryTree2,
  IconBrackets,
  IconChartDots3,
  IconCode,
  IconKey,
  IconLink,
  IconLogin2,
  IconLogout2,
  IconStack2,
  type Icon,
} from '@tabler/icons-react'
import type { Group } from '../../ui/nav/sections.ts'
import type { BlockKind } from '../engine/types.ts'

export const blockIcons: Record<BlockKind, Icon> = {
  input: IconLogin2,
  output: IconLogout2,
  array: IconBrackets,
  queue: IconArrowsRight,
  stack: IconStack2,
  list: IconLink,
  map: IconKey,
  bst: IconBinaryTree,
  tree: IconBinaryTree2,
  graph: IconChartDots3,
  code: IconCode,
}

export const blockMenu: { title: string; group: Group; kinds: BlockKind[] }[] = [
  { title: 'Data', group: 'users', kinds: ['input', 'output'] },
  { title: 'Lists', group: 'cloud', kinds: ['array', 'queue', 'stack', 'list'] },
  { title: 'Keys and trees', group: 'databases', kinds: ['map', 'bst', 'tree', 'graph'] },
  { title: 'Your code', group: 'ai', kinds: ['code'] },
]

export const groupOfBlock = (kind: BlockKind): Group =>
  blockMenu.find((section) => section.kinds.includes(kind))!.group

/** What a block dragged from the menu carries. */
export const BLOCK_DRAG = 'application/x-system-sim-block'
