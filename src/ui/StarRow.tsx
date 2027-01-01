import { IconEye } from '@tabler/icons-react'
import type { Progress } from '../engine/stars.ts'

/** The best stars of a challenge, with an eye if the solution was seen first. */
export function StarRow({ progress }: { progress: Progress }) {
  const { best, afterSolution } = progress
  const label = `${best} of 3 stars${afterSolution ? ', after seeing the solution' : ''}`

  return (
    // Positioned, or the hidden label escapes a scrolling menu and stretches the page.
    <span className="relative flex items-center gap-1 font-normal" title={label}>
      <span aria-hidden="true" className="tracking-wider">
        <span className="text-gold-ink">{'★'.repeat(best)}</span>
        <span className="text-muted">{'☆'.repeat(3 - best)}</span>
      </span>
      {afterSolution && <IconEye aria-hidden="true" size={14} className="text-muted" />}
      <span className="sr-only">{label}</span>
    </span>
  )
}
