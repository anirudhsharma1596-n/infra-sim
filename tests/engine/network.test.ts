import { describe, expect, it } from 'vitest'
import type { ComponentType } from '../../src/catalog/types.ts'
import { addNode, connect, connectionProblem } from '../../src/engine/design.ts'
import { route, type NetworkRules } from '../../src/engine/network.ts'
import { parseProject, type Project } from '../../src/engine/project.ts'
import { streaming } from '../../src/scenarios/streaming/index.ts'

function design(...types: ComponentType[]) {
  let project: Project = streaming.createProject()
  for (const type of types) project = addNode(project, type, { x: 0, y: 0 }).project
  return project
}

const link = (project: Project, ...pairs: [string, string][]) =>
  pairs.reduce((current, [from, to]) => {
    const result = connect(current, from, to)
    if (!result.ok) throw new Error(result.reason)
    return result.project
  }, project)

describe('load balancer connections', () => {
  const project = design('load-balancer', 'app-server', 'app-server', 'database')

  it('sits between Users or a gateway and app servers', () => {
    expect(connectionProblem(project, 'users', 'lb')).toBeNull()
    expect(connectionProblem(project, 'lb', 'app')).toBeNull()
  })

  it('only forwards to app servers, and to one group of them', () => {
    expect(connectionProblem(project, 'lb', 'db')).toBe(
      'Load balancer can only call an App server, not Database.',
    )
    expect(connectionProblem(link(project, ['lb', 'app']), 'lb', 'app2')).toBe(
      'Load balancer already has its group of servers. Raise the instance count of App server instead.',
    )
  })
})

describe('the virtual network', () => {
  it('has no connections', () => {
    const project = design('virtual-network', 'app-server')
    expect(connectionProblem(project, 'app', 'vpc')).toMatch(/surrounds the components/)
    expect(connectionProblem(project, 'vpc', 'app')).toMatch(/surrounds the components/)
  })

  it('is only there once', () => {
    const once = design('virtual-network')
    const twice = addNode(once, 'virtual-network', { x: 1, y: 1 })
    expect(twice.project).toBe(once)
    expect(twice.id).toBe('vpc')

    const file = structuredClone(once)
    file.nodes.push({ ...file.nodes.at(-1)!, id: 'vpc2' })
    expect(parseProject(file)).toEqual({
      ok: false,
      reason: 'A project can have only one virtual network.',
    })
  })
})

describe('what can reach what', () => {
  const project = design(
    'api-gateway',
    'load-balancer',
    'app-server',
    'cache',
    'database',
    'ai-model',
  )
  const rules = (changes: Partial<NetworkRules> = {}): NetworkRules => ({
    id: 'vpc',
    appPrivate: true,
    nat: 'none',
    endpoints: false,
    ...changes,
  })
  const from = (source: string, target: string, network?: NetworkRules) =>
    route({ ...project, network }, source, target)

  it('is everything when the app servers are public', () => {
    expect(from('gateway', 'app', rules({ appPrivate: false }))).toEqual({ ok: true })
    expect(from('app', 'ai', rules({ appPrivate: false }))).toEqual({ ok: true })
    expect(from('app', 'ai')).toEqual({ ok: true })
  })

  it('reaches private servers only through a load balancer', () => {
    expect(from('lb', 'app', rules())).toEqual({ ok: true })
    expect(from('gateway', 'app', rules())).toEqual({
      ok: false,
      reason:
        "gateway can't reach app, which is in a private subnet. Put a load balancer in front of it and call that.",
    })
  })

  it('lets private servers reach the cache, but not the internet without NAT', () => {
    expect(from('app', 'cache', rules())).toEqual({ ok: true })
    expect(from('app', 'ai', rules())).toMatchObject({ ok: false })
    expect(from('app', 'ai', rules({ nat: 'one' }))).toEqual({ ok: true, via: 'vpc' })
  })

  it('reaches the database through an endpoint without using NAT', () => {
    expect(from('app', 'db', rules({ endpoints: true, nat: 'one' }))).toEqual({ ok: true })
    expect(from('app', 'db', rules({ nat: 'one' }))).toEqual({ ok: true, via: 'vpc' })
    expect(from('app', 'db', rules())).toEqual({
      ok: false,
      reason:
        "app can't reach db from its private subnet. Add a NAT gateway or a gateway endpoint in the virtual network's settings.",
    })
    expect(from('app', 'ai', rules({ endpoints: true }))).toMatchObject({ ok: false })
  })
})
