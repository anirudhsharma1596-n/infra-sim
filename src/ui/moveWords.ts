// How a move of a request is put into words, in the Trace tab and on the canvas.
import type { Move } from '../engine/logic/types.ts'

export type Names = (id: string) => string

/** The box a move's connection starts at, and the one it goes to. */
export const ends = ({ kind, from, to }: Move): [caller: string, callee: string] =>
  kind === 'answer' ? [to, from] : [from, to]

/** The user was answered before this, so nobody is waiting for it. */
export const unawaited = (move: Move) =>
  move.kind === 'answer' && !!move.after && move.to === 'users'

/** Whose data a message or an answer holds. */
export function titleOf(move: Move, name: Names) {
  const callee = name(ends(move)[1])
  if (move.kind === 'send') return `${callee} gets`
  return unawaited(move)
    ? `${callee} finishes with ${move.status}`
    : `${callee} gives back · ${move.status}`
}

/** Data laid out to be read. What was cut short can only be shown as it is. */
export function readable(data: string): string {
  try {
    return JSON.stringify(JSON.parse(data), null, 2)
  } catch {
    return data
  }
}

/** Long data is kept only in part, and ends in a mark that says so. */
export const cutNote = (data: string) =>
  data.endsWith('…') ? 'Cut short: only the start of long data is kept.' : null
