import { describe, expect, it } from 'vitest'
import {
  countsOf,
  hash,
  movedBetween,
  SERVER_NAMES,
  hashingLab,
  judge as judgeAnswers,
  type ShardAnswers,
} from '../../src/engine/labs/hashing.ts'
import { runLab } from '../../src/engine/labs/types.ts'
import { solution } from '../../src/labs/hashing/solution.ts'
import { starter } from '../../src/labs/hashing/starter.ts'
import { lineOf, loadLab } from '../../src/sandbox/compile.ts'

const run = (code: string) =>
  runLab(hashingLab, code, { load: loadLab, lineOf: (error) => lineOf(error, 'lab') })

const answersFor = (code: string) => {
  const result = run(code)
  expect(result.error).toBeNull()
  return result.answers as ShardAnswers
}

const judge = (answers: ShardAnswers) => judgeAnswers(answers)
const passed = (code: string) => judge(answersFor(code)).map((test) => test.passed)

describe('the hash helper', () => {
  it('gives the same 32 bit number for the same text', () => {
    expect(hash('user:1')).toBe(hash('user:1'))
    expect(Number.isInteger(hash('user:1'))).toBe(true)
    expect(hash('user:1')).toBeGreaterThanOrEqual(0)
    expect(hash('user:1')).toBeLessThan(2 ** 32)
  })

  it('puts texts that differ by one letter far apart', () => {
    expect(Math.abs(hash('A#1') - hash('A#2'))).toBeGreaterThan(2 ** 24)
  })
})

describe('the consistent hashing tests', () => {
  it('all pass with a hash ring', () => {
    expect(passed(solution)).toEqual([true, true, true, true, true])
  })

  it('find that the starter spreads keys but moves most of them', () => {
    expect(passed(starter)).toEqual([true, true, true, false, false])
  })

  it('say how many keys the busiest server may hold', () => {
    const spread = judge(answersFor(solution))[2]!

    expect(spread.passed).toBe(true)
    expect(spread.detail).toContain('Up to 280 is allowed.')
  })

  it('find that one point for each server spreads keys badly', () => {
    const onePoint = solution.replace('const points = 100', 'const points = 1')
    expect(onePoint).not.toBe(solution)

    expect(passed(onePoint)[2]).toBe(false)
  })

  it('find an answer that changes from one call to the next', () => {
    const turns = `let turn = 0
function shardFor(key, servers) {
  turn += 1
  return servers[turn % servers.length]
}`

    const test = judge(answersFor(turns))[1]!

    expect(test.passed).toBe(false)
    expect(test.detail).toContain('user:')
  })

  it('fail outright when a key goes nowhere, and say where it went', () => {
    const tests = judge(answersFor('function shardFor(key, servers) { return servers[99] }'))

    expect(tests.map((test) => test.passed)).toEqual([false, false, false, false, false])
    expect(tests[0]!.detail).toContain('"undefined"')
  })

  it('do not count a new server that gets nothing as few keys moved', () => {
    const tests = judge(answersFor('function shardFor(key, servers) { return servers[0] }'))

    expect(tests[3]!.passed).toBe(false)
  })

  it('keeps the learner safe from changing the list of servers', () => {
    const sorting = `function shardFor(key, servers) {
  const first = servers.pop()
  return first
}`

    expect(answersFor(sorting).bySize[4]![999]).toBe('D')
  })
})

describe('running the learner code', () => {
  it('asks about every number of servers', () => {
    const answers = answersFor(starter)

    expect(Object.keys(answers.bySize).map(Number)).toEqual([2, 3, 4, 5, 6])
    expect(answers.bySize[6]).toHaveLength(1000)
    expect(countsOf(answers.bySize[4]!, SERVER_NAMES.slice(0, 4))).toHaveLength(4)
    expect(movedBetween(answers.bySize[4]!, answers.bySize[4]!)).toBe(0)
  })

  it('names the line of a syntax error', () => {
    expect(run('function shardFor(key) {\n  return (\n}').error).toMatchObject({ line: 3 })
  })

  it('names the line of a mistake made while running', () => {
    const result = run('function shardFor(key, servers) {\n  return nothing[0]\n}')

    expect(result.error).toMatchObject({ line: 2, message: 'nothing is not defined' })
    expect(result.answers).toBeNull()
  })

  it('says when there is no shardFor', () => {
    expect(run('const a = 1').error?.message).toBe('Define a function called shardFor.')
  })

  it('lets the learner name something hash', () => {
    const own = 'const hash = () => 0\nfunction shardFor(key, servers) { return servers[hash()] }'

    expect(run(own).error).toBeNull()
  })
})
