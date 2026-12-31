// Results cross from the sandbox through a filter, which drops any field it
// doesn't list. Unit tests elsewhere skip that step, so check it here.
import { describe, expect, it } from 'vitest'
import { buildProfileJob } from '../../src/engine/load/job.ts'
import { runProfile } from '../../src/engine/load/profile.ts'
import type { Visit } from '../../src/engine/load/types.ts'
import { VirtualClock } from '../../src/engine/logic/clock.ts'
import { buildJob } from '../../src/engine/logic/job.ts'
import { runLogic } from '../../src/engine/logic/run.ts'
import { lineOf, loadHandler } from '../../src/sandbox/compile.ts'
import { messageSchema } from '../../src/sandbox/messages.ts'
import { streaming } from '../../src/scenarios/streaming/index.ts'
import { referenceProject } from '../../src/scenarios/streaming/solution.ts'

const host = () => ({
  clock: new VirtualClock(),
  nextTurn: () => new Promise<void>((resolve) => setImmediate(resolve)),
  load: loadHandler,
  lineOf,
})

const everyVisit = (visit: Visit): Visit[] => [visit, ...visit.stages.flat().flatMap(everyVisit)]

describe('the filter on what the sandbox sends back', () => {
  it('keeps every part of a load profile', async () => {
    const profiles = await runProfile(buildProfileJob(referenceProject(), streaming), host())
    const visits = profiles.flatMap((item) => item.variants.flatMap((v) => everyVisit(v.root)))
    // The reference design reaches the AI model through NAT, which can fail.
    expect(visits.some((visit) => visit.via)).toBe(true)
    expect(visits.some((visit) => visit.blocked)).toBe(true)

    expect(messageSchema.parse({ type: 'profiled', profiles })).toEqual({
      type: 'profiled',
      profiles,
    })
  })

  it('keeps every part of a test run', async () => {
    const runs = await runLogic(buildJob(referenceProject(), streaming), host())

    expect(messageSchema.parse({ type: 'done', runs })).toEqual({ type: 'done', runs })
  })
})
