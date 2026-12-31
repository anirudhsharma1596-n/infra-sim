// Turns a component's code into its handle function. This evaluates the code, so
// the app only ever calls it inside the sandbox worker.
import { parse } from 'acorn'
import { SimError } from '../engine/logic/errors.ts'
import type { Handle } from '../engine/logic/types.ts'

const sourceName = (id: string) => `sim-${id}.js`

export function loadHandler(id: string, code: string): Handle {
  try {
    // Parsed first because a syntax error from eval doesn't say which line.
    parse(`'use strict';${code}`, { ecmaVersion: 'latest' })
  } catch (error) {
    const { message, loc } = error as SyntaxError & { loc: { line: number } }
    const syntax = new SyntaxError(message.replace(/ \(\d+:\d+\)$/, ''))
    throw Object.assign(syntax, { simLine: loc.line })
  }
  // The wrapper opens on the learner's first line, so line numbers stay theirs.
  const wrapped = `(function () { 'use strict';${code}
;return typeof handle === 'function' ? handle : null })
//# sourceURL=${sourceName(id)}`
  const handle = ((0, eval)(wrapped) as () => Handle | null)()
  if (!handle) throw new SimError('Define a function called handle.')
  return handle
}

export function lineOf(error: unknown, id: string): number | null {
  const { simLine, stack } = (error ?? {}) as { simLine?: unknown; stack?: unknown }
  if (typeof simLine === 'number') return simLine
  if (typeof stack !== 'string') return null
  // Ids are letters, digits and hyphens, so they need no escaping.
  const found = new RegExp(`sim-${id}\\.js:(\\d+):\\d+`).exec(stack)
  return found ? Number(found[1]) : null
}
