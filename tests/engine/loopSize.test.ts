// An Agent Loop can be dragged to another size. Its boxes spread out to fill it,
// it is never smaller than they need, and what is beyond it moves along.
import { describe, expect, it } from 'vitest'
import {
  addNode,
  connect,
  joinLoop,
  moveNodes,
  resizeLoop,
  setParam,
  setStep,
} from '../../src/engine/design.ts'
import { designOf } from '../../src/engine/logic/job.ts'
import { LOOP, loopSize, neededSize } from '../../src/engine/loop.ts'
import { parseProject, type Project } from '../../src/engine/project.ts'
import { NODE_HEIGHT, NODE_WIDTH } from '../../src/engine/size.ts'
import { createBlankProject } from '../../src/scenarios/blank/index.ts'
import { scenarioOf } from '../../src/scenarios/index.ts'
import type { ComponentType } from '../../src/catalog/types.ts'

const nodeOf = (project: Project, id: string) => project.nodes.find((node) => node.id === id)!
const at = (project: Project, id: string) => {
  const { x, y } = nodeOf(project, id)
  return { x, y }
}

function join(project: Project, loop: string, ...ids: string[]): Project {
  return ids.reduce((so, id) => {
    const joined = joinLoop(so, id, loop)
    if (!joined.ok) throw new Error(joined.reason)
    return joined.project
  }, project)
}

/** A loop at 600, 0 holding these boxes, behind a gateway. */
function loopOf(...types: ComponentType[]): Project {
  let project = createBlankProject()
  project = addNode(project, 'api-gateway', { x: 250, y: 0 }).project
  project = addNode(project, 'agent-loop', { x: 600, y: 0 }).project
  const ids: string[] = []
  types.forEach((type, i) => {
    const added = addNode(project, type, { x: 1600, y: i * 100 })
    project = added.project
    ids.push(added.id)
  })
  const joined = connect(project, 'gateway', 'loop')
  return join(joined.ok ? joined.project : project, 'loop', ...ids)
}

/** The loop's size with this much added to what its boxes need. */
const grown = (project: Project, wider: number, taller: number, loop = 'loop') => {
  const need = neededSize(project.nodes, loop)
  return { width: need.width + wider, height: need.height + taller }
}

describe('dragging an Agent Loop to another size', () => {
  it('gives it that size, with the room shared out between its steps', () => {
    const before = loopOf('tool', 'tool', 'tool')
    const size = grown(before, 100, 200)
    const project = resizeLoop(before, 'loop', size)

    expect(loopSize(project.nodes, 'loop')).toEqual(size)
    const moved = (id: string) => ({
      x: at(project, id).x - at(before, id).x,
      y: at(project, id).y - at(before, id).y,
    })
    expect(moved('tool')).toEqual({ x: 50, y: 0 })
    expect(moved('tool2')).toEqual({ x: 50, y: 100 })
    expect(moved('tool3')).toEqual({ x: 50, y: 200 })
    expect(at(project, 'loop')).toEqual(at(before, 'loop'))
  })

  it('keeps boxes with the same number together', () => {
    const before = setStep(loopOf('tool', 'tool', 'tool'), 'tool2', 1)
    const project = resizeLoop(before, 'loop', grown(before, 0, 100))

    expect(at(project, 'tool2').y - at(project, 'tool').y).toBe(NODE_HEIGHT + LOOP.sameGap)
    expect(at(project, 'tool3').y - at(before, 'tool3').y).toBe(100)
  })

  it('puts a box that is alone in the middle of the room', () => {
    const before = loopOf('tool')
    const project = resizeLoop(before, 'loop', grown(before, 60, 80))

    expect(at(project, 'tool')).toEqual({
      x: at(before, 'tool').x + 30,
      y: at(before, 'tool').y + 40,
    })
  })

  it('is never smaller than its boxes need', () => {
    const before = loopOf('tool', 'tool')
    const project = resizeLoop(before, 'loop', { width: 10, height: 10 })

    expect(project).toBe(before)
    expect(loopSize(project.nodes, 'loop')).toEqual(neededSize(project.nodes, 'loop'))
  })

  it('goes back to fitting its boxes', () => {
    const before = loopOf('tool', 'tool')
    const big = resizeLoop(before, 'loop', grown(before, 100, 100))
    const project = resizeLoop(big, 'loop', null)

    expect(project).toEqual(before)
    expect(resizeLoop(before, 'loop', null)).toBe(before)
  })

  it('keeps its size as boxes join, until they need more', () => {
    const before = loopOf('tool')
    const size = grown(before, 0, NODE_HEIGHT * 2)
    let project = resizeLoop(before, 'loop', size)
    project = join(addNode(project, 'tool', { x: 1600, y: 0 }).project, 'loop', 'tool2')
    expect(loopSize(project.nodes, 'loop')).toEqual(size)

    for (const id of ['tool3', 'tool4', 'tool5']) {
      project = join(addNode(project, 'tool', { x: 1600, y: 0 }).project, 'loop', id)
    }
    expect(loopSize(project.nodes, 'loop')).toEqual(neededSize(project.nodes, 'loop'))
    expect(loopSize(project.nodes, 'loop').height).toBeGreaterThan(size.height)
  })

  it('slides along what is beyond it, and brings it back', () => {
    let before = loopOf('tool', 'tool')
    const need = neededSize(before.nodes, 'loop')
    before = addNode(before, 'database', { x: 600 + need.width + 40, y: 80 }).project
    before = addNode(before, 'cache', { x: 620, y: need.height + 40 }).project

    const size = { width: need.width + 120, height: need.height + 90 }
    const project = resizeLoop(before, 'loop', size)
    expect(at(project, 'db')).toEqual({ x: at(before, 'db').x + 120, y: 80 })
    expect(at(project, 'cache')).toEqual({ x: 620, y: at(before, 'cache').y + 90 })
    expect(at(project, 'gateway')).toEqual(at(before, 'gateway'))
    expect(at(project, 'users')).toEqual(at(before, 'users'))

    expect(resizeLoop(project, 'loop', null)).toEqual(before)
  })

  it('can be a loop inside another, which grows around it', () => {
    let before = loopOf('agent-loop')
    before = join(addNode(before, 'tool', { x: 1600, y: 0 }).project, 'loop2', 'tool')
    const outer = loopSize(before.nodes, 'loop')
    before = addNode(before, 'database', { x: 600 + outer.width + 40, y: 60 }).project
    const project = resizeLoop(before, 'loop2', grown(before, 100, 60, 'loop2'))

    expect(loopSize(project.nodes, 'loop')).toEqual({
      width: outer.width + 100,
      height: outer.height + 60,
    })
    expect(at(project, 'db').x).toBe(at(before, 'db').x + 100)
    expect(at(project, 'tool').x).toBe(at(before, 'tool').x + 50)
  })

  it('can be empty', () => {
    const before = loopOf()
    const project = resizeLoop(before, 'loop', grown(before, 80, 80))

    expect(loopSize(project.nodes, 'loop')).toEqual(grown(before, 80, 80))
  })

  it('stays that size through its other changes, and when saved', () => {
    const before = loopOf('tool', 'tool')
    const size = grown(before, 40, 120)
    let project = resizeLoop(before, 'loop', size)
    project = setParam(project, 'loop', 'memoryMb', 1024)
    project = moveNodes(project, [{ id: 'loop', x: 700, y: 10 }])

    const saved = parseProject(JSON.parse(JSON.stringify(project)))
    expect(saved.ok && loopSize(saved.project.nodes, 'loop')).toEqual(size)
    expect(saved.ok && saved.project).toEqual(project)
  })

  it('changes only the picture, not what runs', () => {
    const before = loopOf('tool', 'tool')
    const project = resizeLoop(before, 'loop', grown(before, 100, 100))

    expect(designOf(project, scenarioOf(project))).toEqual(designOf(before, scenarioOf(before)))
  })

  it('is only for loops', () => {
    const before = loopOf('tool')

    expect(resizeLoop(before, 'tool', { width: 900, height: 900 })).toBe(before)
    expect(resizeLoop(before, 'nothing', { width: 900, height: 900 })).toBe(before)
    expect(NODE_WIDTH).toBeLessThan(neededSize(before.nodes, 'loop').width)
  })
})
