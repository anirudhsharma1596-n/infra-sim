// A DSA component's box: how to call it, and whether a newer one has been saved.
import { testEnds } from '../../dsa/engine/check.ts'
import { runsAs } from '../../dsa/engine/design.ts'
import type { DsaComponent } from '../../dsa/engine/types.ts'
import { parseValues } from '../../dsa/engine/values.ts'
import { useComponentStore } from '../../dsa/store/componentStore.ts'
import { useDesignStore } from '../../store/designStore.ts'
import { button } from '../buttons.ts'

const heading = 'text-xs font-semibold tracking-wide text-muted uppercase'

export function Algorithm({ id, algorithm }: { id: string; algorithm: DsaComponent }) {
  const saved = useComponentStore((state) =>
    state.saved.find((other) => other.name === algorithm.name),
  )
  const newer = saved && runsAs(saved) !== runsAs(algorithm) ? saved : null
  const { input } = testEnds(algorithm)
  // The values it was saved with, as something to start from.
  const example = JSON.stringify(input ? parseValues(input.setting) : [])

  return (
    <section className="flex flex-col gap-1">
      <h3 className={heading}>How to call it</h3>
      <code className="text-xs break-words">
        await send('{id}', {example})
      </code>
      <p className="text-muted">It answers 200, with the list that reached Output as the body.</p>
      {newer && (
        <div className="flex flex-col items-start gap-1">
          <p className="text-warn">▲ A newer version is saved.</p>
          <button
            type="button"
            className={button}
            onClick={() => useDesignStore.getState().setAlgorithm(id, newer)}
          >
            Use the new version
          </button>
        </div>
      )}
    </section>
  )
}
