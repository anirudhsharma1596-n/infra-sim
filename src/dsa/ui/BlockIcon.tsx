import { tones } from '../../ui/tones.ts'
import type { BlockKind } from '../engine/types.ts'
import { blockIcons, groupOfBlock } from './blockLooks.ts'

/** A block's picture, in its menu's colour. The name beside it says the same. */
export function BlockIcon({ kind, size }: { kind: BlockKind; size: 'box' | 'menu' }) {
  const Picture = blockIcons[kind]
  const group = groupOfBlock(kind)
  return (
    <span
      aria-hidden="true"
      data-group={group}
      className={`flex shrink-0 items-center justify-center rounded-md border ${tones[group]} ${
        size === 'box' ? 'size-7' : 'size-6'
      }`}
    >
      <Picture size={size === 'box' ? 18 : 16} stroke={1.75} />
    </span>
  )
}
