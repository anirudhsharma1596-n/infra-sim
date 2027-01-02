// Turns the learner's code into a function. This evaluates the code, so the app
// only ever calls it inside the sandbox worker.
import { parse } from 'acorn'
import type { DsaHost } from '../dsa/engine/run.ts'
import type { LabFunction } from '../engine/labs/types.ts'
import { SimError } from '../engine/logic/errors.ts'
import type { Handle } from '../engine/logic/types.ts'

const sourceName = (id: string) => `sim-${id}.js`

/** The function called `name` that the code defines. It can use the helpers. */
function loadFunction<T>(
  id: string,
  code: string,
  name: string,
  helpers: Record<string, unknown> = {},
): T {
  try {
    // Parsed first because a syntax error from eval doesn't say which line.
    parse(`'use strict';${code}`, { ecmaVersion: 'latest' })
  } catch (error) {
    const { message, loc } = error as SyntaxError & { loc: { line: number } }
    const syntax = new SyntaxError(message.replace(/ \(\d+:\d+\)$/, ''))
    throw Object.assign(syntax, { simLine: loc.line })
  }
  // The wrapper opens on the learner's first line, so line numbers stay theirs.
  // Helpers sit one function further out, so the code may reuse their names.
  const wrapped = `(function (${Object.keys(helpers).join()}) { return function () { 'use strict';${code}
;return typeof ${name} === 'function' ? ${name} : null } })
//# sourceURL=${sourceName(id)}`
  const outer = (0, eval)(wrapped) as (...values: unknown[]) => () => T | null
  const found = outer(...Object.values(helpers))()
  if (!found) throw new SimError(`Define a function called ${name}.`)
  return found
}

export const loadHandler = (id: string, code: string) => loadFunction<Handle>(id, code, 'handle')

export const loadLab = (code: string, entry: string, helpers: Record<string, unknown>) =>
  loadFunction<LabFunction>('lab', code, entry, helpers)

export function lineOf(error: unknown, id: string): number | null {
  const { simLine, stack } = (error ?? {}) as { simLine?: unknown; stack?: unknown }
  if (typeof simLine === 'number') return simLine
  if (typeof stack !== 'string') return null
  // Ids are letters, digits and hyphens, so they need no escaping.
  const found = new RegExp(`sim-${id}\\.js:(\\d+):\\d+`).exec(stack)
  return found ? Number(found[1]) : null
}

/** The function a DSA canvas block's source is. It is already wrapped. */
export const loadBlock = (id: string, source: string) =>
  (0, eval)(`${source}\n//# sourceURL=${sourceName(id)}`) as ReturnType<DsaHost['load']>
