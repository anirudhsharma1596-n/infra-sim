// Every lab there is, by the id its address uses.
import { balancerLab } from './balancer.ts'
import { bloomLab } from './bloom.ts'
import { cacheLab } from './cache.ts'
import { dpoLab } from './dpo.ts'
import { hashingLab } from './hashing.ts'
import { limiterLab } from './limiter.ts'
import { poolLab } from './pool.ts'
import { rlhfLab } from './rlhf.ts'
import { sftLab } from './sft.ts'
import { topKLab } from './topk.ts'
import { trieLab } from './trie.ts'
import type { Lab } from './types.ts'

export const labIds = [
  'consistent-hashing',
  'cache-eviction',
  'rate-limiter',
  'load-balancing',
  'thread-pool',
  'bloom-filter',
  'autocomplete',
  'top-k',
  'sft',
  'dpo',
  'rlhf',
] as const
export type LabId = (typeof labIds)[number]

export const labs: Record<LabId, Lab> = {
  'consistent-hashing': hashingLab,
  'cache-eviction': cacheLab,
  'rate-limiter': limiterLab,
  'load-balancing': balancerLab,
  'thread-pool': poolLab,
  'bloom-filter': bloomLab,
  autocomplete: trieLab,
  'top-k': topKLab,
  sft: sftLab,
  dpo: dpoLab,
  rlhf: rlhfLab,
}

export const isLabId = (id: string): id is LabId => (labIds as readonly string[]).includes(id)
