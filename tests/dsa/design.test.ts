// What can be done on the DSA canvas.
import { describe, expect, it } from 'vitest'
import {
  addBlock,
  connect,
  emptyDesign,
  nameOf,
  removeItems,
  startProblem,
  wireId,
  wireProblem,
} from '../../src/dsa/engine/design.ts'
import { example, exampleIds } from '../../src/dsa/engine/examples.ts'
import { designSchema } from '../../src/dsa/engine/schema.ts'
import { parseValues } from '../../src/dsa/engine/values.ts'
import type { BlockKind, DsaDesign } from '../../src/dsa/engine/types.ts'

const make = (...kinds: BlockKind[]): DsaDesign =>
  kinds.reduce((design, kind) => addBlock(design, kind, { x: 0, y: 0 }).design, emptyDesign())

describe('blocks', () => {
  it('get ids and names that tell them apart', () => {
    const design = make('input', 'queue', 'queue')

    expect(design.blocks.map((block) => block.id)).toEqual(['input', 'queue', 'queue2'])
    expect(design.blocks.map((block) => nameOf(design, block.id))).toEqual([
      'Input',
      'Queue 1',
      'Queue 2',
    ])
  })

  it('are not put on top of each other', () => {
    const [first, second] = make('queue', 'stack').blocks
    expect([second!.x, second!.y]).not.toEqual([first!.x, first!.y])
  })

  it('take their wires with them when removed', () => {
    const wired = connect(
      connect(make('input', 'queue', 'output'), 'input', 'queue'),
      'queue',
      'output',
    )
    const left = removeItems(wired, ['queue'], [])

    expect(left.blocks.map((block) => block.id)).toEqual(['input', 'output'])
    expect(left.wires).toEqual([])
  })
})

describe('wires', () => {
  const design = make('input', 'queue', 'output')

  it('go from an out dot to an in dot, once', () => {
    expect(wireProblem(design, 'queue', 'queue')).toBe("A block can't connect to itself.")
    expect(wireProblem(design, 'queue', 'input')).toBe(
      'Data starts at Input, so nothing goes into it.',
    )
    expect(wireProblem(design, 'output', 'queue')).toBe(
      'Output is the end, so nothing comes out of it.',
    )
    expect(wireProblem(connect(design, 'input', 'queue'), 'input', 'queue')).toBe(
      'Those two are already connected.',
    )
    expect(wireProblem(design, 'input', 'queue')).toBeNull()
  })

  it('may go round in a loop', () => {
    const loop = connect(make('queue', 'graph'), 'queue', 'graph')
    expect(wireProblem(loop, 'graph', 'queue')).toBeNull()
  })
})

describe('uses wires', () => {
  const design = make('input', 'code', 'map', 'output')

  it('go from a Code block to a data block', () => {
    expect(wireProblem(design, 'map', 'code', true)).toBe(
      'Only a Code block can use another block.',
    )
    for (const target of ['input', 'output']) {
      expect(wireProblem(design, 'code', target, true)).toBe(
        'Code can use a data block, such as a Map or a Stack.',
      )
    }
    const joined = connect(design, 'code', 'map', true)
    expect(joined.wires).toEqual([{ from: 'code', to: 'map', uses: true }])
    expect(wireProblem(joined, 'code', 'map', true)).toBe('Those two are already connected.')
  })

  it('may sit beside a data wire between the same two, and come off on their own', () => {
    const both = connect(connect(design, 'code', 'map'), 'code', 'map', true)

    expect(both.wires.map(wireId)).toEqual(['code>map', 'code>map>uses'])
    expect(removeItems(both, [], ['code>map>uses']).wires).toEqual([{ from: 'code', to: 'map' }])
  })
})

it('keeps the tests when blocks and wires change', () => {
  const tests = [{ input: '1', expect: '1' }]
  const design = { ...make('input', 'output'), tests }

  expect(removeItems(design, ['output'], []).tests).toEqual(tests)
  expect(connect(design, 'input', 'output').tests).toEqual(tests)
  expect(addBlock(design, 'map', { x: 0, y: 0 }).design.tests).toEqual(tests)
})

it('says what is missing before a run', () => {
  expect(startProblem(make('queue'))).toBe(
    'Add an Input with values and connect its out dot. Data starts there.',
  )
  expect(startProblem(connect(make('input', 'output'), 'input', 'output'))).toBeNull()
})

it('reads numbers as numbers and the rest as text', () => {
  expect(parseValues(' 5, -2.5, A , "b",, ')).toEqual([5, -2.5, 'A', 'b'])
})

it('saves and reads back every example', () => {
  for (const id of exampleIds) {
    expect(designSchema.parse(JSON.parse(JSON.stringify(example(id))))).toEqual(example(id))
  }
})
