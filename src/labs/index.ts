// The code each lab starts with, in each language.
import type { LabId } from '../engine/labs/index.ts'
import type { Language } from '../engine/project.ts'
import { pythonStarter as balancerPython } from './balancer/python.ts'
import { starter as balancer } from './balancer/starter.ts'
import { pythonStarter as bloomPython } from './bloom/python.ts'
import { starter as bloom } from './bloom/starter.ts'
import { pythonStarter as cachePython } from './cache/python.ts'
import { starter as cache } from './cache/starter.ts'
import { pythonStarter as dpoPython } from './dpo/python.ts'
import { starter as dpo } from './dpo/starter.ts'
import { pythonStarter as hashingPython } from './hashing/python.ts'
import { starter as hashing } from './hashing/starter.ts'
import { pythonStarter as limiterPython } from './limiter/python.ts'
import { starter as limiter } from './limiter/starter.ts'
import { pythonStarter as poolPython } from './pool/python.ts'
import { starter as pool } from './pool/starter.ts'
import { pythonStarter as rlhfPython } from './rlhf/python.ts'
import { starter as rlhf } from './rlhf/starter.ts'
import { pythonStarter as sftPython } from './sft/python.ts'
import { starter as sft } from './sft/starter.ts'
import { pythonStarter as topKPython } from './topk/python.ts'
import { starter as topK } from './topk/starter.ts'
import { pythonStarter as triePython } from './trie/python.ts'
import { starter as trie } from './trie/starter.ts'

export const starters: Record<LabId, string> = {
  'consistent-hashing': hashing,
  'cache-eviction': cache,
  'rate-limiter': limiter,
  'load-balancing': balancer,
  'thread-pool': pool,
  'bloom-filter': bloom,
  autocomplete: trie,
  'top-k': topK,
  sft,
  dpo,
  rlhf,
}

export const pythonStarters: Record<LabId, string> = {
  'consistent-hashing': hashingPython,
  'cache-eviction': cachePython,
  'rate-limiter': limiterPython,
  'load-balancing': balancerPython,
  'thread-pool': poolPython,
  'bloom-filter': bloomPython,
  autocomplete: triePython,
  'top-k': topKPython,
  sft: sftPython,
  dpo: dpoPython,
  rlhf: rlhfPython,
}

export const starterFor = (id: LabId, language: Language) =>
  (language === 'python' ? pythonStarters : starters)[id]
