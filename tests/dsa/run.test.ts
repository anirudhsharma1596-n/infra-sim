// The DSA canvas: values moving from block to block, as dsa.md describes.
import { describe, expect, it } from 'vitest'
import { checkDsa } from '../../src/dsa/engine/check.ts'
import { example, exampleIds } from '../../src/dsa/engine/examples.ts'
import { MAX_STEPS, runDsa } from '../../src/dsa/engine/run.ts'
import type { Block, BlockKind, DsaDesign, DsaResult, Move } from '../../src/dsa/engine/types.ts'
import { newBlock } from '../../src/dsa/engine/blocks.ts'
import { lineOf, loadBlock } from '../../src/sandbox/compile.ts'

const run = (design: DsaDesign) => runDsa(design, { load: loadBlock, lineOf })

const block = (id: string, kind: BlockKind, over: Partial<Block> = {}): Block => ({
  ...newBlock(id, kind, { x: 0, y: 0 }),
  ...over,
})

/** Blocks joined one after the other. */
function chain(...blocks: Block[]): DsaDesign {
  return {
    blocks,
    wires: blocks.slice(1).map((to, at) => ({ from: blocks[at]!.id, to: to.id })),
  }
}

const input = (values: string) => block('input', 'input', { setting: values })
const output = () => block('output', 'output')
const code = (each: string, over: Partial<Block> = {}) =>
  block('code', 'code', { code: each, setting: '', ...over })

const moves = (result: DsaResult) =>
  result.steps.filter((step): step is Move => step.kind === 'move')

/** The last state of a block that the run shows. */
function stateOf(result: DsaResult, id: string) {
  for (const step of [...result.steps].reverse()) {
    if (step.kind === 'end') {
      if (step.block === id) return step.state
    } else if (step.to === id) return step.target
    else if (step.from === id) return step.source
  }
  throw new Error(`${id} never ran`)
}

const answer = (result: DsaResult) => stateOf(result, 'output').items

/** What a used block holds at the end. */
const heldBy = (result: DsaResult, id: string) =>
  result.steps.at(-1)!.used.find((other) => other.block === id)!.state.items

describe('the examples give what dsa.md says, with Output at the end', () => {
  it('sum: the total, the counts and the list', () => {
    const result = run(example('sum'))

    expect(result.error).toBeNull()
    expect(moves(result)).toHaveLength(20)
    expect(stateOf(result, 'code').vars).toEqual([['sum', '21']])
    expect(stateOf(result, 'map').entries).toEqual([
      ['5', '2'],
      ['3', '1'],
      ['8', '1'],
    ])
    expect(stateOf(result, 'list').items).toEqual(['5', '3', '5', '8'])
    expect(answer(result)).toEqual(['5', '3', '5', '8'])
  })

  it('graph search with a queue visits every node once', () => {
    const result = run(example('bfs'))

    expect(result.error).toBeNull()
    expect(moves(result)).toHaveLength(20)
    expect(answer(result)).toEqual(['A', 'B', 'C', 'D', 'E'])
  })

  it('a BST sends the values back sorted', () => {
    const result = run(example('sort'))

    expect(result.error).toBeNull()
    expect(moves(result)).toHaveLength(15)
    expect(answer(result)).toEqual(['20', '30', '40', '50', '70'])
  })

  it('total gives one answer, after the last value', () => {
    const result = run(example('total'))

    expect(result.error).toBeNull()
    expect(answer(result)).toEqual(['21'])
    expect(result.steps.filter((step) => step.kind === 'end')).toMatchObject([
      { block: 'code', ops: ['returns 21'] },
    ])
  })
})

describe('what leaves a block', () => {
  it('a queue waits for the input to end, then sends from the front', () => {
    const result = run(chain(input('1, 2, 3'), block('queue', 'queue'), output()))

    expect(moves(result).map((move) => `${move.from} ${move.value}`)).toEqual([
      'input 1',
      'input 2',
      'input 3',
      'queue 1',
      'queue 2',
      'queue 3',
    ])
    expect(answer(result)).toEqual(['1', '2', '3'])
  })

  it('a stack sends from the top', () => {
    const result = run(chain(input('1, 2, 3'), block('stack', 'stack'), output()))
    expect(answer(result)).toEqual(['3', '2', '1'])
  })

  it('an array keeps its values and marks the ones it has sent', () => {
    const result = run(chain(input('1, 2'), block('array', 'array'), output()))

    expect(answer(result)).toEqual(['1', '2'])
    expect(stateOf(result, 'array')).toMatchObject({ items: ['1', '2'], sent: 2 })
  })

  it('a list returned is sent one at a time, and nothing returned stops there', () => {
    const result = run(chain(input('1, 2'), code('if (i === 1) return [i, i * 10]'), output()))

    expect(answer(result)).toEqual(['1', '10'])
    expect(moves(result).find((move) => move.value === '2' && move.to === 'code')?.ops).toEqual([
      'stops here',
    ])
  })

  it('the end of an earlier block comes before the end of a later one', () => {
    const count = block('count', 'code', {
      code: 'n++',
      atEnd: 'return n',
      setting: 'n = 0',
    })
    const double = block('double', 'code', {
      code: 'got = i * 2',
      atEnd: 'return got',
      setting: 'got = 0',
    })
    const design = chain(input('7, 8, 9'), count, double, output())
    // The later block was added to the canvas first.
    design.blocks = [design.blocks[0]!, double, count, design.blocks[3]!]

    expect(answer(run(design))).toEqual(['6'])
  })

  it('stops a flow that never ends', () => {
    const design = chain(input('1'), block('queue', 'queue'), code('return i'))
    design.wires.push({ from: 'code', to: 'queue' })
    const result = run(design)

    expect(result.stopped).toBe(true)
    expect(result.steps).toHaveLength(MAX_STEPS)
  })
})

describe('what each move says', () => {
  const said = (each: string, setting: string) => {
    const result = run(chain(input('5'), code(each, { setting })))
    expect(result.error).toBeNull()
    return moves(result)[0]!.ops
  }

  it('shows the sum being worked out', () => {
    expect(said('sum = sum + i', 'sum = 0')).toEqual(['sum = 0 + 5 = 5'])
    expect(said('sum += i', 'sum = 2')).toEqual(['sum = 2 + 5 = 7'])
    expect(said('count++', 'count = 0')).toEqual(['count = 0 + 1 = 1'])
    expect(said('best = Math.max(best, i)', 'best = 0')).toEqual(['best = Math.max(0, 5) = 5'])
    expect(said('last = i', '')).toEqual(['last = 5'])
  })

  it('says what changed when the code is not that simple', () => {
    expect(said('[a, b] = [i, i]', '')).toEqual(['a = 5 (was 0)', 'b = 5 (was 0)'])
  })

  it('says what a structure did', () => {
    const result = run(chain(input('50, 30'), block('bst', 'bst')))

    expect(moves(result).map((move) => move.ops)).toEqual([
      ['bst.insert(50)'],
      ['bst.insert(30): left of 50'],
    ])
    expect(moves(result)[1]!.fresh).toEqual(['1'])
  })

  it('marks what was just added', () => {
    const result = run(chain(input('4, 4'), block('map', 'map')))
    expect(moves(result)[1]!.fresh).toEqual(['4'])
    const queued = run(chain(input('1, 2'), block('queue', 'queue')))
    expect(moves(queued)[1]!.fresh).toEqual(['1'])
  })
})

describe('the variables of a code block', () => {
  const vars = (each: string, setting = '') =>
    stateOf(run(chain(input('5'), code(each, { setting }))), 'code').vars

  it('are not made out of words in comments or text', () => {
    const result = run(
      chain(input('5'), code("// total = every value\nreturn 'n = ' + i"), output()),
    )

    expect(stateOf(result, 'code').vars).toEqual([])
    expect(answer(result)).toEqual(['n = 5'])
  })

  it('do not include the ones declared in the code', () => {
    expect(vars('let x = i\nx = x + 1\n;[1].map((y) => (y = 2))')).toEqual([])
  })

  it('are kept from one value to the next, and start as typed', () => {
    const result = run(
      chain(
        input('3, 9, 4'),
        code('best = Math.max(best, i)\nseen.add(i)', {
          setting: 'best = -Infinity\nseen = new Set()',
          atEnd: 'return [best, seen.size]',
        }),
        output(),
      ),
    )

    expect(result.error).toBeNull()
    expect(answer(result)).toEqual(['9', '3'])
  })

  it('may be declared in the starting values', () => {
    expect(vars('sum = sum + i', 'let sum = 1')).toEqual([['sum', '6']])
  })
})

describe('mistakes name the block', () => {
  it('in code that cannot be read, with the line', () => {
    const result = run(chain(input('1'), code('const a = 1\nreturn (')))

    expect(result.steps).toEqual([])
    expect(result.error).toMatchObject({ block: 'code', line: 2 })
    expect(result.error?.message).toContain('SyntaxError')
  })

  it('in code that fails, keeping the moves before it', () => {
    const result = run(
      chain(input('1, 2'), code('// a note\nif (i > 1) nope()\nreturn i'), output()),
    )

    expect(result.error).toMatchObject({ block: 'code', line: 2, atEnd: false })
    expect(result.error?.message).toBe('ReferenceError: nope is not defined')
    expect(answer(result)).toEqual(['1'])
  })

  it('in the code for the end', () => {
    const result = run(chain(input('1'), code('n = i', { atEnd: '\nreturn missing' })))
    expect(result.error).toMatchObject({ block: 'code', line: 2, atEnd: true })
  })

  it('in the starting values', () => {
    const result = run(chain(input('1'), code('return i', { setting: 'sum = ' })))
    expect(result.error).toMatchObject({ block: 'code', starting: true })
  })
})

describe('the top of a stack and the front of a queue', () => {
  it('let matching pairs cancel, leaving what has no partner', () => {
    const pairs = 'if (stack.top == i) {\n  stack.pop(i)\n} else {\n  stack.push(i)\n}'
    const result = run(
      chain(
        input('5, 3, 5, 8, 1, 1, 3'),
        block('bst', 'bst'),
        block('stack', 'stack', { code: pairs }),
        output(),
      ),
    )

    expect(result.error).toBeNull()
    expect(answer(result)).toEqual(['8'])
  })

  it('can be looked at without being taken out', () => {
    const sums = 'stack.push(stack.isEmpty() ? i : stack.peek() + i)'
    const stacked = run(chain(input('1, 2, 3'), block('stack', 'stack', { code: sums }), output()))
    expect(answer(stacked)).toEqual(['6', '3', '1'])

    const first = 'queue.push(queue.isEmpty() ? i : queue.front * 10 + queue.peek() * i)'
    const queued = run(chain(input('1, 2, 3'), block('queue', 'queue', { code: first }), output()))
    expect(answer(queued)).toEqual(['1', '12', '13'])
  })
})

/** Code that may call the other blocks, which have no data wires unless given. */
function using(design: DsaDesign, ...blocks: Block[]): DsaDesign {
  return {
    ...design,
    blocks: [...design.blocks, ...blocks],
    wires: [...design.wires, ...blocks.map(({ id }) => ({ from: 'code', to: id, uses: true }))],
  }
}

const used = (result: DsaResult, id: string) =>
  result.steps.flatMap((step) => step.used.find((other) => other.block === id)?.ops ?? [])

describe('code that uses another block', () => {
  it('two sum: asks the map before it adds to it', () => {
    const result = run(example('twosum'))

    expect(result.error).toBeNull()
    expect(answer(result)).toEqual(['2', '7'])
    expect(used(result, 'map').slice(0, 4)).toEqual([
      'map.has(7) → false',
      'map.set(2, true)',
      'map.has(2) → true',
      'map.has(-2) → false',
    ])
  })

  it('shows what the used block holds after each move', () => {
    const result = run(
      using(chain(input('4, 4'), code('map.set(i, (map.get(i) || 0) + 1)')), block('map', 'map')),
    )

    expect(result.steps.map((step) => step.used[0]!.state.entries)).toEqual([
      [['4', '1']],
      [['4', '2']],
    ])
    expect(used(result, 'map')).toEqual([
      'map.get(4) → undefined',
      'map.set(4, 1)',
      'map.get(4) → 1',
      'map.set(4, 2)',
    ])
  })

  it('checks brackets with a stack, and answers at the end', () => {
    const match = `if (i === '(' || i === '[') stack.push(i)
else if (stack.top === (i === ')' ? '(' : '[')) stack.pop()
else bad = 1`
    const brackets = (values: string) =>
      run(
        using(
          chain(
            input(values),
            code(match, { setting: 'bad = 0', atEnd: 'return bad === 0 && stack.isEmpty()' }),
            output(),
          ),
          block('stack', 'stack'),
        ),
      )

    expect(answer(brackets('(, [, ], )'))).toEqual(['true'])
    expect(answer(brackets('(, ], )'))).toEqual(['false'])
    expect(answer(brackets('(, ('))).toEqual(['false'])
  })

  it('calls each block by its id, when there are two of a kind', () => {
    const result = run(
      using(
        chain(input('1, 2'), code('stack.push(i)\nstack2.push(i * 10)')),
        block('stack', 'stack'),
        block('stack2', 'stack'),
      ),
    )

    expect(heldBy(result, 'stack')).toEqual(['1', '2'])
    expect(heldBy(result, 'stack2')).toEqual(['10', '20'])
    expect(used(result, 'stack2')).toEqual(['stack2.push(10)', 'stack2.push(20)'])
  })

  it('can walk a graph it uses', () => {
    const result = run(
      using(
        chain(input('A'), code('graph.seen.add(i)\nreturn graph.neighbors(i)'), output()),
        block('graph', 'graph'),
      ),
    )

    expect(answer(result)).toEqual(['B', 'C'])
    expect(used(result, 'graph')).toEqual(['graph.neighbors(A) → ["B", "C"]'])
    expect(result.steps[0]!.used[0]!.state.seen).toEqual(['A'])
  })

  it('says how to connect a block it has no wire to', () => {
    const design = chain(input('1'), code('map.set(i, 1)'))
    const result = run({ ...design, blocks: [...design.blocks, block('map', 'map')] })

    expect(result.error?.message).toBe(
      'ReferenceError: map is not defined. Connect this code to the Map with a "uses" wire.',
    )
  })
})

describe('test cases', () => {
  const check = (design: DsaDesign) => checkDsa(design, { load: loadBlock, lineOf })

  it('every example passes its own', () => {
    for (const id of exampleIds) {
      for (const result of check(example(id))) expect(result).toMatchObject({ passed: true })
    }
    expect(example('twosum').tests!.length).toBeGreaterThan(2)
  })

  const total = (atEnd: string, tests: DsaDesign['tests']): DsaDesign => ({
    ...chain(input('9'), code('sum = sum + i', { setting: 'sum = 0', atEnd }), output()),
    tests,
  })

  it('put their own values in Input, and compare what reaches Output', () => {
    const results = check(
      total('return sum', [
        { input: '1, 2', expect: '3' },
        { input: '1, 2', expect: '4' },
        { input: '', expect: '0' },
      ]),
    )

    expect(results.map((result) => result.passed)).toEqual([true, false, true])
    expect(results[1]!.got).toEqual(['3'])
  })

  it('want the values in order, and nothing when none is expected', () => {
    const passOn = (expect: string): DsaDesign => ({
      ...chain(input(''), code('if (i > 1) return i'), output()),
      tests: [{ input: '1, 2, 3', expect }],
    })

    expect(check(passOn('2, 3'))[0]!.passed).toBe(true)
    expect(check(passOn('3, 2'))[0]!.passed).toBe(false)
    expect(check(passOn(''))[0]!.passed).toBe(false)
    expect(check({ ...passOn(''), tests: [{ input: '1', expect: '' }] })[0]!.passed).toBe(true)
  })

  it('fail when the code does, and say where', () => {
    const [result] = check(total('return nope', [{ input: '1', expect: '1' }]))

    expect(result).toMatchObject({ passed: false, error: { block: 'code', atEnd: true } })
  })
})
