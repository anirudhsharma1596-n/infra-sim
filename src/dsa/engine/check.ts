// Runs each test case on a fresh canvas: its values go into Input, and what
// reaches Output is compared with what was expected.
import { runDsa, type DsaHost } from './run.ts'
import type { DsaDesign, TestCase, TestResult } from './types.ts'
import { parseValues, show } from './values.ts'

/** The tests feed the first Input and read the first Output. */
export const testEnds = (design: DsaDesign) => ({
  input: design.blocks.find((block) => block.kind === 'input'),
  output: design.blocks.find((block) => block.kind === 'output'),
})

function check(design: DsaDesign, test: TestCase, host: DsaHost): TestResult {
  const { input, output } = testEnds(design)
  const blocks = design.blocks.map((block) =>
    block.id === input?.id ? { ...block, setting: test.input } : block,
  )
  const { steps, error, stopped } = runDsa({ ...design, blocks }, host)

  const last = steps.findLast((step) => step.kind === 'move' && step.to === output?.id)
  const got = last?.kind === 'move' ? last.target.items : []
  const wanted = parseValues(test.expect).map(show)
  const same = got.length === wanted.length && got.every((value, at) => value === wanted[at])

  return { passed: same && !error && !stopped, got, error, stopped }
}

export const checkDsa = (design: DsaDesign, host: DsaHost): TestResult[] =>
  (design.tests ?? []).map((test) => check(design, test, host))
