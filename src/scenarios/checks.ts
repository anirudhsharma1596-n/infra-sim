// What the challenges' tests ask of a run.
import { isDatabase, type ComponentType } from '../catalog/types.ts'
import type { Call, RequestRun } from '../engine/logic/types.ts'

export { same } from '../engine/logic/same.ts'

const flatten = (call: Call): Call[] => [call, ...call.calls.flatMap(flatten)]

export const visits = (run: RequestRun, type: ComponentType) =>
  flatten(run.trace).filter((call) => call.type === type)

/** Calls to a database, whichever one the design uses. */
export const stored = (run: RequestRun) =>
  flatten(run.trace).filter((call) => isDatabase(call.type))

export const wantStatus = (run: RequestRun, ...wanted: number[]) =>
  wanted.includes(run.response?.status ?? 0)
    ? null
    : `Expected status ${wanted.join(' or ')}, got ${run.response?.status}.`
