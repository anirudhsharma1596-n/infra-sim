import type { LabId } from '../../engine/labs/index.ts'
import { BalancerLab } from './BalancerLab.tsx'
import { BloomLab } from './BloomLab.tsx'
import { CacheLab } from './CacheLab.tsx'
import { HashingLab } from './HashingLab.tsx'
import { LimiterLab } from './LimiterLab.tsx'
import { PoolLab } from './PoolLab.tsx'
import { TopKLab } from './TopKLab.tsx'
import { DpoLab, RlhfLab, SftLab } from './TrainingLabs.tsx'
import { TrieLab } from './TrieLab.tsx'

const screens: Record<LabId, () => React.JSX.Element> = {
  'consistent-hashing': HashingLab,
  'cache-eviction': CacheLab,
  'rate-limiter': LimiterLab,
  'load-balancing': BalancerLab,
  'thread-pool': PoolLab,
  'bloom-filter': BloomLab,
  autocomplete: TrieLab,
  'top-k': TopKLab,
  sft: SftLab,
  dpo: DpoLab,
  rlhf: RlhfLab,
}

export function LabScreen({ lab }: { lab: LabId }) {
  const Screen = screens[lab]
  return (
    <main className="flex min-h-0 flex-1">
      <Screen />
    </main>
  )
}
