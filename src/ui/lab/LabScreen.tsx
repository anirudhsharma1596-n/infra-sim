import type { ComponentType } from '../../catalog/types.ts'
import { freePosition } from '../../engine/design.ts'
import type { LabId } from '../../engine/labs/index.ts'
import { useDesignStore } from '../../store/designStore.ts'
import { canvasRoute, goTo } from '../nav/route.ts'
import { Sidebar } from '../nav/Sidebar.tsx'
import { BalancerLab } from './BalancerLab.tsx'
import { BloomLab } from './BloomLab.tsx'
import { CacheLab } from './CacheLab.tsx'
import { HashingLab } from './HashingLab.tsx'
import { LimiterLab } from './LimiterLab.tsx'
import { TopKLab } from './TopKLab.tsx'
import { DpoLab, RlhfLab, SftLab } from './TrainingLabs.tsx'
import { TrieLab } from './TrieLab.tsx'

const screens: Record<LabId, () => React.JSX.Element> = {
  'consistent-hashing': HashingLab,
  'cache-eviction': CacheLab,
  'rate-limiter': LimiterLab,
  'load-balancing': BalancerLab,
  'bloom-filter': BloomLab,
  autocomplete: TrieLab,
  'top-k': TopKLab,
  sft: SftLab,
  dpo: DpoLab,
  rlhf: RlhfLab,
}

export function LabScreen({ lab }: { lab: LabId }) {
  /** The canvas isn't on screen, so put the component there and go and look. */
  function addThenShow(type: ComponentType) {
    const { project, add } = useDesignStore.getState()
    add(type, freePosition(project, { x: 200, y: 0 }))
    // The canvas used last, which is the one the component went onto.
    goTo(canvasRoute(project.scenarioId))
  }

  const Screen = screens[lab]
  return (
    <main className="flex min-h-0 flex-1">
      <Sidebar onAdd={addThenShow} />
      <Screen />
    </main>
  )
}
