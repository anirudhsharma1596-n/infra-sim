// A DSA component being called: the list sent goes into its Input, and what
// reaches its Output is the answer.
import { createDsa, type DsaHost, type DsaRun } from '../../dsa/engine/run.ts'
import { testEnds } from '../../dsa/engine/check.ts'
import { nameOf } from '../../dsa/engine/design.ts'
import type { DsaDesign } from '../../dsa/engine/types.ts'
import type { SimResponse } from './types.ts'

const MAX_VALUES = 1000
/** Far more than the canvas plays, as nothing is recorded. */
const MAX_MOVES = 10_000

export interface Answer {
  response: SimResponse
  /** What is wrong with the component, when it is its own fault. */
  problem?: string
}

const isValue = (value: unknown) => typeof value === 'number' || typeof value === 'string'

/** What a run came to, in words, when it didn't end well. */
function problemWith(design: DsaDesign, { error, stopped }: DsaRun): string | null {
  if (error) {
    const line = error.line === null ? '' : `, line ${error.line}`
    const part = error.atEnd ? ' (At the end)' : error.starting ? ' (Starting values)' : ''
    return `${nameOf(design, error.block)}${part}${line}: ${error.message}`
  }
  return stopped ? 'It did not stop. Is there a loop that never ends?' : null
}

/** A component ready to be called. What it holds lasts as long as it does. */
export function createAlgorithm(design: DsaDesign, host: DsaHost) {
  const { input, output } = testEnds(design)
  const run =
    input && output ? createDsa(design, host, { record: false, maxMoves: MAX_MOVES }) : null

  return (message: unknown): Answer => {
    const values = Array.isArray(message)
      ? (message as unknown[])
      : isValue(message)
        ? [message]
        : null
    if (!values) {
      return { response: { status: 400, body: 'Send a list of values, such as [2, 7, 11].' } }
    }
    if (values.length > MAX_VALUES) {
      return { response: { status: 400, body: `Send at most ${MAX_VALUES} values at a time.` } }
    }
    const result = run?.(values)
    const problem = result
      ? problemWith(design, result)
      : 'It needs an Input and an Output. Save it again from the DSA canvas.'
    return problem
      ? { response: { status: 500, body: problem }, problem }
      : { response: { status: 200, body: result!.output } }
  }
}
