// Dragging boxes into an Agent Loop, adding them there, and undoing it.
import { describe, expect, it } from 'vitest'
import type { ComponentType } from '../../src/catalog/types.ts'
import { addNode, loopAt } from '../../src/engine/design.ts'
import { stepsOf } from '../../src/engine/loop.ts'
import { createBlankProject } from '../../src/scenarios/blank/index.ts'
import { useDesignStore } from '../../src/store/designStore.ts'

const store = () => useDesignStore.getState()
const project = () => store().project
const nodeOf = (id: string) => project().nodes.find((node) => node.id === id)!
const order = () =>
  stepsOf(project().nodes, 'loop').map(({ step, members }) => [step, members.map((n) => n.id)])

/** An empty loop at 600, 0, with these boxes off to the side. */
function withBoxes(...types: ComponentType[]) {
  let next = addNode(createBlankProject(), 'agent-loop', { x: 600, y: 0 }).project
  types.forEach((type, i) => {
    next = addNode(next, type, { x: 1200, y: i * 100 }).project
  })
  store().load(next)
}

/** Where a box has to be put to be inside the loop. */
const inLoop = () => ({ x: nodeOf('loop').x + 20, y: nodeOf('loop').y + 50 })

describe('the loop in the store', () => {
  it('takes in a box dragged onto it, and undo takes it out again', () => {
    withBoxes('tool')
    const to = { id: 'tool', ...inLoop() }
    store().move([to], true)
    store().move([to], false)

    expect(order()).toEqual([[1, ['tool']]])

    store().undo()
    expect(nodeOf('tool')).not.toHaveProperty('loop')
    expect(nodeOf('tool').x).toBe(1200)
  })

  it('adds a new box as the last step', () => {
    withBoxes('tool')
    store().joinLoop('tool', 'loop')
    store().addStep('loop', 'ai-model')

    expect(order()).toEqual([
      [1, ['tool']],
      [2, ['ai']],
    ])
  })

  it('takes a box dropped from the menu straight in', () => {
    withBoxes()
    store().add('tool', inLoop())

    expect(order()).toEqual([[1, ['tool']]])
  })

  it('keeps a box that can’t be a step outside, and says why', () => {
    withBoxes()
    store().add('database', inLoop())

    expect(nodeOf('db')).not.toHaveProperty('loop')
    expect(store().notice).toMatch(/Only a Tool/)
    expect(loopAt(project(), nodeOf('db'))).toBeNull()
  })

  it('takes a second loop in, and then a box into that one', () => {
    withBoxes()
    store().add('agent-loop', inLoop())
    expect(order()).toEqual([[1, ['loop2']]])

    store().add('tool', { x: nodeOf('loop2').x + 20, y: nodeOf('loop2').y + 50 })
    expect(nodeOf('tool').loop).toBe('loop2')
  })

  it('makes turning handoff on one undo step', () => {
    withBoxes('agent')
    store().joinLoop('agent', 'loop')
    store().setHandoff('agent', true)
    expect(nodeOf('agent').handoff).toBe(true)

    store().undo()
    expect(nodeOf('agent')).not.toHaveProperty('handoff')
    expect(order()).toEqual([[1, ['agent']]])
  })

  it('makes choosing a check one undo step, also for a new box', () => {
    withBoxes('tool')
    store().joinLoop('tool', 'loop')
    store().addCritic('loop')

    expect(nodeOf('ai').critic).toBe(true)
    expect(order()).toEqual([[1, ['tool']]])

    store().undo()
    expect(project().nodes.map((node) => node.id)).not.toContain('ai')

    store().setCritic('loop', 'tool')
    expect(nodeOf('tool').critic).toBe(true)
    store().undo()
    expect(nodeOf('tool')).not.toHaveProperty('critic')
  })

  it('makes each rule about a step one undo step', () => {
    withBoxes('tool')
    store().joinLoop('tool', 'loop')
    store().setRules('tool', { tries: 3 })
    store().setRules('tool', { approval: 'no' })

    expect(nodeOf('tool')).toMatchObject({ tries: 3, approval: 'no' })
    store().undo()
    expect(nodeOf('tool')).not.toHaveProperty('approval')
    expect(nodeOf('tool').tries).toBe(3)
    store().undo()
    expect(nodeOf('tool')).not.toHaveProperty('tries')
  })
})
