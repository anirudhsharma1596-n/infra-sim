import { describe, expect, it } from 'vitest'
import type { ComponentType } from '../../src/catalog/types.ts'
import {
  addNode,
  connect,
  connectionProblem,
  freePosition,
  moveNodes,
  removeElements,
} from '../../src/engine/design.ts'
import type { Project } from '../../src/engine/project.ts'
import { streaming } from '../../src/scenarios/streaming/index.ts'

/** A new streaming project with these components added. */
function withNodes(...types: ComponentType[]): Project {
  return types.reduce(
    (project, type) => addNode(project, type, { x: 0, y: 0 }).project,
    streaming.createProject(),
  )
}

function linked(project: Project, ...pairs: [string, string][]): Project {
  return pairs.reduce((current, [from, to]) => {
    const result = connect(current, from, to)
    if (!result.ok) throw new Error(result.reason)
    return result.project
  }, project)
}

describe('addNode', () => {
  it('gives readable ids that user code can refer to', () => {
    const project = withNodes('database', 'database', 'database', 'app-server')
    expect(project.nodes.map((node) => node.id)).toEqual(['users', 'db', 'db2', 'db3', 'app'])
  })
})

describe('connectionProblem', () => {
  const project = withNodes('api-gateway', 'cdn', 'app-server', 'database', 'cache')

  it('allows the streaming wiring', () => {
    const wired = linked(
      withNodes('api-gateway', 'cdn', 'app-server', 'cache', 'database', 'object-storage', 'ai-model'),
      ['users', 'gateway'],
      ['gateway', 'app'],
      ['users', 'cdn'],
      ['cdn', 'storage'],
      ['app', 'cache'],
      ['app', 'db'],
      ['app', 'ai'],
    )
    expect(wired.edges).toHaveLength(7)
  })

  it('only lets Users call the CDN or the API gateway', () => {
    expect(connectionProblem(project, 'users', 'db')).toBe(
      "Users can only call the CDN, the API gateway, a load balancer, a rate limiter or a WebSocket, not Database.",
    )
  })

  it('does not let a store call anything', () => {
    expect(connectionProblem(project, 'db', 'cache')).toBe(
      "Database only answers requests. It doesn't call other components.",
    )
  })

  it('does not let anything call Users', () => {
    expect(connectionProblem(project, 'app', 'users')).toBe(
      'Nothing calls Users: requests start there.',
    )
  })

  it('blocks self-links, repeats and loops', () => {
    const wired = linked(project, ['gateway', 'app'])
    expect(connectionProblem(wired, 'app', 'app')).toBe("A component can't call itself.")
    expect(connectionProblem(wired, 'gateway', 'app')).toBe('API gateway already calls App server.')
    expect(connectionProblem(wired, 'app', 'gateway')).toBe(
      'That would make a loop: API gateway already leads to App server.',
    )
  })
})

describe('removeElements', () => {
  it('removes a component together with its connections', () => {
    const wired = linked(withNodes('cdn', 'object-storage'), ['users', 'cdn'], ['cdn', 'storage'])
    const result = removeElements(wired, ['cdn'], [])
    expect(result.nodes.map((node) => node.id)).toEqual(['users', 'storage'])
    expect(result.edges).toEqual([])
  })

  it('never removes Users', () => {
    const project = withNodes('cdn')
    expect(removeElements(project, ['users'], [])).toBe(project)
  })

  it('removes a single connection', () => {
    const wired = linked(withNodes('cdn'), ['users', 'cdn'])
    expect(removeElements(wired, [], [{ from: 'users', to: 'cdn' }]).edges).toEqual([])
  })
})

describe('moveNodes', () => {
  it('returns the same project when nothing moved', () => {
    const project = withNodes('cdn')
    const { x, y } = project.nodes[1]!
    expect(moveNodes(project, [{ id: 'cdn', x, y }])).toBe(project)
  })

  it('moves only the named component', () => {
    const project = withNodes('cdn')
    const moved = moveNodes(project, [{ id: 'cdn', x: 500, y: 40 }])
    expect(moved.nodes[1]).toMatchObject({ x: 500, y: 40 })
    expect(moved.nodes[0]).toBe(project.nodes[0])
  })
})

describe('freePosition', () => {
  it('keeps the preferred spot when it is empty', () => {
    expect(freePosition(streaming.createProject(), { x: 900, y: 900 })).toEqual({ x: 900, y: 900 })
  })

  it('moves away from a component that is already there', () => {
    const project = streaming.createProject()
    const users = project.nodes[0]!
    const spot = freePosition(project, users)
    expect(Math.abs(spot.x - users.x) >= 168 || Math.abs(spot.y - users.y) >= 72).toBe(true)
  })

  it('does not go left of the preferred spot, so arrows keep pointing right', () => {
    let project = streaming.createProject()
    for (let i = 0; i < 7; i += 1) {
      project = addNode(project, 'cache', freePosition(project, { x: 0, y: 0 })).project
    }
    expect(project.nodes.every((node) => node.x >= 0)).toBe(true)
  })
})
