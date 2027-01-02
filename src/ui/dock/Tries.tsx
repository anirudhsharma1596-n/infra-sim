// Calls made again after a no or a failure. They are the extra load that retries
// put on a box, often just when it can least take it.
import { displayName } from '../../engine/design.ts'
import { retried } from '../../engine/load/soFar.ts'
import type { Tick } from '../../engine/load/types.ts'
import { useDesignStore } from '../../store/designStore.ts'
import { count } from '../format.ts'

/** Tries for each call. A few among many need a second decimal to be seen at all. */
function each(calls: number, repeats: number): string {
  const tries = calls / (calls - repeats)
  return tries.toFixed(tries < 1.1 ? 2 : 1)
}

/**
 * Box by box: the second it was tried most, or, while a run plays, how it is in
 * the second being shown.
 */
export function LoadTries({ ticks, now }: { ticks: Tick[]; now?: boolean }) {
  const nodes = useDesignStore((state) => state.project.nodes)
  const boxes = retried(ticks)
  if (boxes.length === 0) return null
  const name = (id: string) => {
    const node = nodes.find((other) => other.id === id)
    return node ? displayName(node) : id
  }

  return (
    <div data-testid="tries">
      <p className="font-semibold">Tries{now ? ' this second' : ''}:</p>
      <ul>
        {boxes.map((box) => {
          const current = ticks.at(-1)!.nodes[box.component]!
          const calls = now ? current.arrivals : box.calls
          const repeats = now ? (current.repeats ?? 0) : box.repeats
          return (
            <li key={box.component}>
              {name(box.component)}:{' '}
              {calls < 0.5 ? (
                'no calls'
              ) : (
                <>
                  <span className="font-semibold">
                    {each(calls, repeats)} tries per call{now ? '' : ' at worst'}
                  </span>{' '}
                  · {count(calls)} calls a second, {count(repeats)} of them tries again
                  {!now && ` (second ${box.second})`}
                </>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
