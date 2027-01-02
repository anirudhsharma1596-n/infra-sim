// How the data of a request is shown travelling. A connection carries a message
// one way and its answer back. An Agent Loop has no connections drawn to its
// boxes, so arrows are shown in it from its numbers: they are only a picture, and
// the design's connections stay as they are.
import type { Move } from './logic/types.ts'
import { planOf } from './loop.ts'
import type { ProjectNode } from './project.ts'

export type ArrowKind =
  /** From where the request comes into the loop to a box. */
  | 'in'
  /** From a box to one that is given what it answered. */
  | 'on'
  /** From the model to a box it may pick. */
  | 'pick'
  /** From the check back to the start, when it says no. */
  | 'again'
  /** From a box back to where the loop answers from. */
  | 'out'

export interface LoopArrow {
  id: string
  loop: string
  kind: ArrowKind
  /** A box, or the loop itself for the way in and out. */
  from: string
  to: string
}

/** One arrow a move travels along, forwards or back. */
export interface Leg {
  /** A loop arrow's id, or a connection's, which is `from->to`. */
  arrow: string
  back: boolean
}

function arrowsOf(nodes: readonly ProjectNode[], loop: string): LoopArrow[] {
  const { dynamic, first, deciders, picked, handoffs, critic } = planOf(nodes, loop)
  const arrows: LoopArrow[] = []
  const add = (kind: ArrowKind, from: string, to: string) =>
    arrows.push({ id: `${kind}:${from}>${to}@${loop}`, loop, kind, from, to })
  /** What the next box is given its message by. The loop stands for its way in. */
  let ends = [loop]
  const onTo = (to: string) => {
    for (const from of ends) add(from === loop ? 'in' : 'on', from, to)
  }

  for (const { members } of first) {
    for (const node of members) onTo(node.id)
    ends = members.map((node) => node.id)
  }
  // With no model to pick, or two of them, nothing after the numbers can run.
  const model = dynamic && deciders.length === 1 ? deciders[0]! : null
  if (model) {
    onTo(model.id)
    for (const node of picked) add('pick', model.id, node.id)
    for (const node of handoffs) add('out', node.id, loop)
    ends = [model.id]
  }
  if (ends[0] === loop) return arrows

  if (critic) {
    for (const from of ends) add('on', from, critic.id)
    const start = first[0]?.members ?? (model ? [model] : [])
    for (const node of start) add('again', critic.id, node.id)
    ends = [critic.id]
  }
  for (const from of ends) add('out', from, loop)
  return arrows
}

/** The arrows shown inside every Agent Loop of a design. */
export const loopArrows = (nodes: readonly ProjectNode[]): LoopArrow[] =>
  nodes.filter((node) => node.type === 'agent-loop').flatMap((node) => arrowsOf(nodes, node.id))

const forwards = (arrows: LoopArrow[]): Leg[] =>
  arrows.map((arrow) => ({ arrow: arrow.id, back: false }))

/** For each move of a request, the arrows its data travels along, if it moves at all. */
export function legsOf(nodes: readonly ProjectNode[], moves: readonly Move[]): Leg[][] {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const arrows = loopArrows(nodes)

  /** What the loop has done before this move, since it was last asked. */
  const earlier = (at: number, loop: string) => {
    let start = at - 1
    while (start > 0 && !(moves[start]!.kind === 'send' && moves[start]!.to === loop)) start--
    return moves.slice(Math.max(0, start), at)
  }

  /** Whether the loop asks for nothing more before it answers. */
  const isLast = (at: number, loop: string) => {
    for (const move of moves.slice(at + 1)) {
      if (move.from !== loop) continue
      return move.kind === 'answer'
    }
    return true
  }

  function sent(at: number, loop: string, box: string): Leg[] {
    const into = arrows.filter((arrow) => arrow.loop === loop && arrow.to === box)
    const pick = into.filter((arrow) => arrow.kind === 'pick')
    if (pick.length > 0) return forwards(pick)

    const { dynamic, deciders, critic } = planOf(nodes, loop)
    const before = earlier(at, loop)
    const judged = before.findLastIndex(
      (move) => move.kind === 'answer' && move.from === critic?.id,
    )
    // Sent to already in this round, a model has what it is told with it.
    if (dynamic && box === deciders[0]?.id) {
      const since = before.slice(judged + 1)
      if (since.some((move) => move.kind === 'send' && move.from === loop && move.to === box)) {
        return []
      }
    }
    if (judged >= 0) {
      const again = into.filter((arrow) => arrow.kind === 'again')
      if (again.length > 0) return forwards(again)
    }
    return forwards(into.filter((arrow) => arrow.kind === 'in' || arrow.kind === 'on'))
  }

  function answered(at: number, loop: string, box: string): Leg[] {
    const out = arrows.filter(
      (arrow) => arrow.loop === loop && arrow.from === box && arrow.kind === 'out',
    )
    const pick = arrows.find(
      (arrow) => arrow.loop === loop && arrow.to === box && arrow.kind === 'pick',
    )
    if (pick) {
      // A box the user is handed over to answers them itself, if it works.
      const done = isLast(at, loop) && (moves[at]!.status ?? 0) < 300
      return done && out.length > 0 ? forwards(out) : [{ arrow: pick.id, back: true }]
    }
    return isLast(at, loop) ? forwards(out) : []
  }

  return moves.map((move, at) => {
    if (move.kind === 'person') return []
    const answer = move.kind === 'answer'
    // The user had an answer before this one, so it goes to nobody.
    if (answer && move.after && byId.get(move.to)?.type === 'users') return []
    const [caller, callee] = answer ? [move.to, move.from] : [move.from, move.to]
    const inLoop = byId.get(callee)?.loop === caller && byId.get(caller)?.type === 'agent-loop'
    if (!inLoop) return [{ arrow: `${caller}->${callee}`, back: answer }]
    return answer ? answered(at, caller, callee) : sent(at, caller, callee)
  })
}
