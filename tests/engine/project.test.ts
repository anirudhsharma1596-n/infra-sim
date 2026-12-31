import { describe, expect, it } from 'vitest'
import { addNode, connect } from '../../src/engine/design.ts'
import { parseProject, type Project } from '../../src/engine/project.ts'
import { streaming } from '../../src/scenarios/streaming/index.ts'

function sample(): Project {
  const added = addNode(streaming.createProject(), 'cdn', { x: 240, y: 0 }).project
  const result = connect(added, 'users', 'cdn')
  if (!result.ok) throw new Error(result.reason)
  return result.project
}

const reasonFor = (input: unknown) => {
  const result = parseProject(input)
  return result.ok ? null : result.reason
}

describe('parseProject', () => {
  it('accepts a project after a round trip through JSON', () => {
    const project = sample()
    expect(parseProject(JSON.parse(JSON.stringify(project)))).toEqual({ ok: true, project })
  })

  it('keeps code on a component', () => {
    const project = sample()
    project.nodes[1]!.code = 'async function handle() {}'
    const result = parseProject(project)
    expect(result.ok && result.project.nodes[1]!.code).toBe('async function handle() {}')
  })

  it('rejects traffic that would take forever to simulate', () => {
    const project = sample()
    project.traffic.durationS = 1e9
    expect(reasonFor(project)).toMatch(/traffic\.durationS/)
    project.traffic = { ...project.traffic, durationS: 60, rps: 1e12 }
    expect(reasonFor(project)).toMatch(/traffic\.rps/)
  })

  it('rejects something that is not a project', () => {
    expect(reasonFor({ hello: 'world' })).toMatch(/isn't a System Sim project/)
    expect(reasonFor(null)).toMatch(/isn't a System Sim project/)
  })

  it('rejects an unknown component type', () => {
    const project = sample()
    const input = { ...project, nodes: [{ ...project.nodes[0], type: 'mainframe' }], edges: [] }
    expect(reasonFor(input)).toMatch(/nodes\.0\.type/)
  })

  it('rejects two components with the same id', () => {
    const project = sample()
    project.nodes.push({ ...project.nodes[1]! })
    expect(reasonFor(project)).toBe('Two components share the id "cdn".')
  })

  it('needs exactly one Users component', () => {
    const project = sample()
    expect(reasonFor({ ...project, nodes: project.nodes.slice(1), edges: [] })).toBe(
      'A project needs exactly one Users component.',
    )
  })

  it('rejects connections that the canvas would not allow', () => {
    const project = sample()
    expect(reasonFor({ ...project, edges: [{ from: 'users', to: 'ghost' }] })).toBe(
      'A connection points at a component that does not exist.',
    )
    expect(reasonFor({ ...project, edges: [...project.edges, ...project.edges] })).toBe(
      'Users already calls CDN.',
    )
  })
})
