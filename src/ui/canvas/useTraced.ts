// What the canvas shows of the request being followed: what crosses which arrow
// at the picked move, and the box it happens at. Nothing unless the Trace tab is
// the chosen one and the run still matches the design. Hiding the panel keeps it,
// for a bigger view.
import { useMemo } from 'react'
import { displayName } from '../../engine/design.ts'
import { legsOf } from '../../engine/flow.ts'
import type { Move } from '../../engine/logic/types.ts'
import { useDesignStore } from '../../store/designStore.ts'
import { useDockStore } from '../../store/dockStore.ts'
import { useRunStore } from '../../store/runStore.ts'
import { designSignature } from '../../store/signature.ts'
import { CROSS_MS, followed, useTraceStore } from '../../store/traceStore.ts'
import { titleOf, type Names } from '../moveWords.ts'
import type { Token } from './TracedEdges.tsx'
import type { Peek } from './usePeek.tsx'

export interface Traced {
  /** What crosses each arrow, by the arrow's id. */
  tokens: Map<string, Token>
  /** The box the move happens at. */
  box: string
  /** What to write on that box, when nothing crosses an arrow to show it. */
  note?: string
  /** All of the data the note is about. */
  peek?: Peek
}

/** Enough of some data to know it by. */
const short = (data: string) => (data.length > 26 ? `${data.slice(0, 25)}…` : data)

/** What a box says when a move stays with it. */
function noteOf(move: Move, moves: readonly Move[]) {
  if (move.kind === 'person') return `a person says ${move.data}`
  if (move.kind === 'send') return `has ${short(move.data)}`
  const finished = move.after && moves[0]?.from === move.to
  return `${finished ? 'finishes with' : 'gives back'} ${short(move.data)}`
}

export function useTraced(): Traced | null {
  const showing = useDockStore((state) => state.tab === 'trace')
  const results = useRunStore((state) => state.results)
  const ranSignature = useRunStore((state) => state.ranSignature)
  const running = useRunStore((state) => state.running)
  const nodes = useDesignStore((state) => state.project.nodes)
  const current = useDesignStore((state) => designSignature(state.project) === ranSignature)
  const request = useTraceStore((state) => state.request)
  const at = useTraceStore((state) => state.at)
  const again = useTraceStore((state) => state.again)
  const speed = useTraceStore((state) => state.speed)

  const moves = showing && current && !running ? followed(results, request)?.moves : undefined
  const legs = useMemo(() => (moves ? legsOf(nodes, moves) : []), [nodes, moves])

  return useMemo(() => {
    if (!moves?.length) return null
    const index = Math.min(at, moves.length - 1)
    const move = moves[index]!
    const ways = legs[index] ?? []
    const name: Names = (id) => {
      const node = nodes.find((other) => other.id === id)
      return node ? displayName(node) : id
    }
    const peek: Peek = {
      title: titleOf(move, name),
      data: move.data,
      bad: move.kind === 'answer' && (move.status ?? 0) >= 400,
    }
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const tokens = new Map<string, Token>(
      ways.map(({ arrow, back }) => [
        arrow,
        {
          key: `${request}:${index}:${again}`,
          text: short(move.data),
          peek,
          back,
          ms: still ? 0 : CROSS_MS / speed,
        },
      ]),
    )
    // What goes somewhere is at the far end. What goes nowhere stays where it was.
    const stays = ways.length === 0
    const box = stays && move.kind === 'answer' ? move.from : move.to
    // A person's yes or no is all said in its note.
    const note = stays && { note: noteOf(move, moves), ...(move.kind !== 'person' && { peek }) }
    return { tokens, box, ...note }
  }, [moves, legs, nodes, at, again, speed, request])
}
