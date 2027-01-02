// Every change to a DSA design goes through here.
import { blockTypes, hasIn, hasOut, isData, newBlock } from './blocks.ts'
import type { BlockKind, DsaDesign, Wire } from './types.ts'
import { parseValues } from './values.ts'

/** What decides how a canvas runs: not where its boxes sit, or what it is called. */
export const runsAs = ({ blocks, wires }: DsaDesign) =>
  JSON.stringify([
    blocks.map(({ id, kind, code, atEnd, setting }) => [id, kind, code, atEnd, setting]),
    wires,
  ])

/** About the size of a box, for placing new ones. */
const WIDTH = 210
const HEIGHT = 150

export const emptyDesign = (): DsaDesign => ({ blocks: [], wires: [] })

export const wireId = (wire: Wire) => `${wire.from}>${wire.to}${wire.uses ? '>uses' : ''}`

/** "Queue", or "Queue 2" when there are several. */
export function nameOf(design: DsaDesign, id: string): string {
  const block = design.blocks.find((other) => other.id === id)
  if (!block) return id
  const same = design.blocks.filter((other) => other.kind === block.kind)
  const number = same.length > 1 ? ` ${same.indexOf(block) + 1}` : ''
  return `${blockTypes[block.kind].label}${number}`
}

/** The nearest spot to the one asked for that no other box is on. */
export function freeSpot(design: DsaDesign, at: { x: number; y: number }) {
  const taken = (x: number, y: number) =>
    design.blocks.some((b) => Math.abs(b.x - x) < WIDTH - 20 && Math.abs(b.y - y) < HEIGHT - 20)
  for (let ring = 0; ring < 20; ring++) {
    for (const [dx, dy] of [
      [0, ring],
      [ring, 0],
      [-ring, 0],
      [0, -ring],
    ] as const) {
      const x = Math.round(at.x + dx * WIDTH)
      const y = Math.round(at.y + dy * HEIGHT)
      if (!taken(x, y)) return { x, y }
    }
  }
  return { x: Math.round(at.x), y: Math.round(at.y) }
}

export function addBlock(design: DsaDesign, kind: BlockKind, at: { x: number; y: number }) {
  const ids = new Set(design.blocks.map((block) => block.id))
  let id: string = kind
  for (let n = 2; ids.has(id); n++) id = `${kind}${n}`
  const block = newBlock(id, kind, freeSpot(design, at))
  return { design: { ...design, blocks: [...design.blocks, block] }, id }
}

/** Why two blocks can't be joined, or null when they can. */
export function wireProblem(
  design: DsaDesign,
  from: string,
  to: string,
  uses = false,
): string | null {
  const source = design.blocks.find((block) => block.id === from)
  const target = design.blocks.find((block) => block.id === to)
  if (!source || !target) return 'There is no such block.'
  if (from === to) return "A block can't connect to itself."
  if (uses) {
    if (source.kind !== 'code') return 'Only a Code block can use another block.'
    if (!isData(target.kind)) return 'Code can use a data block, such as a Map or a Stack.'
  } else {
    if (!hasIn(target.kind)) return 'Data starts at Input, so nothing goes into it.'
    if (!hasOut(source.kind)) return 'Output is the end, so nothing comes out of it.'
  }
  const there = (wire: Wire) => wire.from === from && wire.to === to && !!wire.uses === uses
  return design.wires.some(there) ? 'Those two are already connected.' : null
}

export function connect(design: DsaDesign, from: string, to: string, uses = false): DsaDesign {
  if (wireProblem(design, from, to, uses)) return design
  return { ...design, wires: [...design.wires, { from, to, ...(uses && { uses }) }] }
}

export function removeItems(design: DsaDesign, blocks: string[], wires: string[]): DsaDesign {
  return {
    ...design,
    blocks: design.blocks.filter((block) => !blocks.includes(block.id)),
    wires: design.wires.filter(
      (wire) =>
        !blocks.includes(wire.from) && !blocks.includes(wire.to) && !wires.includes(wireId(wire)),
    ),
  }
}

/** What is missing before anything can move, or null. */
export function startProblem(design: DsaDesign): string | null {
  const starts = design.blocks.some(
    (block) =>
      block.kind === 'input' &&
      parseValues(block.setting).length > 0 &&
      design.wires.some((wire) => wire.from === block.id),
  )
  return starts ? null : 'Add an Input with values and connect its out dot. Data starts there.'
}
