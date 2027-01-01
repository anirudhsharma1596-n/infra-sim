// The button that judges the design, at the top of every challenge that has stars.
import { IconStarFilled } from '@tabler/icons-react'
import { scenarioOf } from '../scenarios/index.ts'
import { useDesignStore } from '../store/designStore.ts'
import { usePanelStore } from '../store/panelStore.ts'
import { useStarsStore } from '../store/starsStore.ts'
import { gold } from './buttons.ts'

export function CheckStars() {
  const checking = useStarsStore((state) => state.checking)
  const judged = useDesignStore((state) => scenarioOf(state.project).budgetUsd !== undefined)
  if (!judged) return null

  return (
    <button
      type="button"
      className={`${gold} text-sm`}
      disabled={checking}
      onClick={() => {
        // The result, and any question about imported code, are on the goals.
        usePanelStore.getState().show('goals')
        void useStarsStore.getState().check()
      }}
    >
      <IconStarFilled size={15} aria-hidden="true" />
      {checking ? 'Checking…' : 'Check my stars'}
    </button>
  )
}
