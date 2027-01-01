// The code each lab starts with.
import type { LabId } from '../engine/labs/index.ts'
import { starter as balancer } from './balancer/starter.ts'
import { starter as bloom } from './bloom/starter.ts'
import { starter as cache } from './cache/starter.ts'
import { starter as dpo } from './dpo/starter.ts'
import { starter as hashing } from './hashing/starter.ts'
import { starter as limiter } from './limiter/starter.ts'
import { starter as rlhf } from './rlhf/starter.ts'
import { starter as sft } from './sft/starter.ts'
import { starter as topK } from './topk/starter.ts'
import { starter as trie } from './trie/starter.ts'

export const starters: Record<LabId, string> = {
  'consistent-hashing': hashing,
  'cache-eviction': cache,
  'rate-limiter': limiter,
  'load-balancing': balancer,
  'bloom-filter': bloom,
  autocomplete: trie,
  'top-k': topK,
  sft,
  dpo,
  rlhf,
}
