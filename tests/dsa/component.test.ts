// A DSA canvas used as a component: values go in, values come out, and no moves
// are recorded on the way.
import { describe, expect, it } from 'vitest'
import { newBlock } from '../../src/dsa/engine/blocks.ts'
import { example } from '../../src/dsa/engine/examples.ts'
import { createDsa, runDsa } from '../../src/dsa/engine/run.ts'
import type { Block, BlockKind, DsaDesign } from '../../src/dsa/engine/types.ts'
import { lineOf, loadBlock } from '../../src/sandbox/compile.ts'

const host = { load: loadBlock, lineOf }

const block = (id: string, kind: BlockKind, over: Partial<Block> = {}): Block => ({
  ...newBlock(id, kind, { x: 0, y: 0 }),
  ...over,
})

function chain(...blocks: Block[]): DsaDesign {
  return {
    blocks,
    wires: blocks.slice(1).map((to, at) => ({ from: blocks[at]!.id, to: to.id })),
  }
}

const input = () => block('input', 'input', { setting: '1, 2' })
const output = () => block('output', 'output')
const use = (design: DsaDesign, ...blocks: string[]): DsaDesign => ({
  blocks: [...design.blocks, ...blocks.map((id) => block(id, 'map', { code: '' }))],
  wires: [...design.wires, ...blocks.map((to) => ({ from: 'code', to, uses: true }))],
})

/** Passes on only what it has not had before. */
const seen = use(
  chain(
    input(),
    block('code', 'code', {
      code: 'if (map.has(i)) return\nmap.set(i, true)\nreturn i',
      setting: '',
    }),
    output(),
  ),
  'map',
)

const run = (design: DsaDesign, options = {}) =>
  createDsa(design, host, { record: false, ...options })

describe('running a canvas as a component', () => {
  it('puts the values given into Input, and gives back what reaches Output as it is', () => {
    const result = run(example('twosum'))([8, 3, 1])

    expect(result.error).toBeNull()
    expect(result.output).toEqual([8, 1])
    expect(result.steps).toEqual([])
  })

  it('takes the values saved in Input when none are given', () => {
    expect(run(example('twosum'))().output).toEqual([2, 7])
    expect(runDsa(example('twosum'), host).output).toEqual([2, 7])
  })

  it('keeps what its blocks hold from one call to the next', () => {
    const call = run(seen)

    expect(call([5, 3, 5]).output).toEqual([5, 3])
    expect(call([3, 8]).output).toEqual([8])
    expect(call([8]).output).toEqual([])
  })

  it('keeps a variable, and an Array sends on only what is new', () => {
    const total = chain(
      input(),
      block('array', 'array'),
      block('code', 'code', { code: 'sum = sum + i\nreturn sum', setting: 'sum = 0' }),
      output(),
    )
    const call = run(total)

    expect(call([1, 2]).output).toEqual([1, 3])
    expect(call([10]).output).toEqual([13])
  })

  it('may take more moves than the canvas plays', () => {
    const many = Array.from({ length: 400 }, (_, at) => at)
    const result = run(chain(input(), block('queue', 'queue'), output()), { maxMoves: 10_000 })(
      many,
    )

    expect(result.stopped).toBe(false)
    expect(result.output).toHaveLength(400)
  })

  it('is stopped when it would go round for ever', () => {
    const round: DsaDesign = {
      blocks: [input(), block('code', 'code', { setting: '' }), block('queue', 'queue')],
      wires: [
        { from: 'input', to: 'code' },
        { from: 'code', to: 'queue' },
        { from: 'queue', to: 'code' },
      ],
    }

    expect(run(round, { maxMoves: 50 })([1]).stopped).toBe(true)
  })

  it('names the block and the line when its code is wrong, each time', () => {
    const call = run(chain(input(), block('code', 'code', { code: '\nreturn x', setting: '' })))

    expect(call([1]).error).toMatchObject({ block: 'code', line: 2 })
    expect(call([1]).error).toMatchObject({ block: 'code', line: 2 })
  })
})
