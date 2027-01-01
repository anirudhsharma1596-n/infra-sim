import { useDockStore } from '../../store/dockStore.ts'
import { useReviewStore, type Asker } from '../../store/reviewStore.ts'
import { button, run } from '../buttons.ts'

/** Asks before code from a file is run. */
export function Review({ at = 'dock' }: { at?: Asker }) {
  const pending = useReviewStore((state) => state.pending)
  if (pending?.at !== at) return null
  const { approve, dismiss } = useReviewStore.getState()

  return (
    <div
      role="alertdialog"
      // It may be above where the panel is scrolled to.
      ref={(box) => box?.scrollIntoView({ block: 'nearest' })}
      aria-labelledby="review-title"
      className="flex flex-col items-start gap-2 rounded-md border border-ink p-3"
    >
      <h3 id="review-title" className="font-semibold">
        Run code from a file?
      </h3>
      <p>
        The code for {pending.ids.join(', ')} came from an imported file. Read code you didn't write
        before you run it. It runs sealed off from the network and from your saved work.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={run} onClick={() => void approve()}>
          Run it
        </button>
        <button
          type="button"
          className={button}
          onClick={() => useDockStore.getState().openCode(pending.ids[0]!)}
        >
          Read it first
        </button>
        <button type="button" className={button} onClick={dismiss}>
          Cancel
        </button>
      </div>
    </div>
  )
}
