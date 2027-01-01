import { describe, expect, it } from 'vitest'
import { buildProfileJob } from '../../src/engine/load/job.ts'
import { buildJob, codeFor } from '../../src/engine/logic/job.ts'
import { parseProject, type Project } from '../../src/engine/project.ts'
import { shop } from '../../src/scenarios/ecommerce/index.ts'
import { streaming } from '../../src/scenarios/streaming/index.ts'
import { referenceProject as shopProject } from '../../src/scenarios/ecommerce/solution.ts'
import { referenceProject } from '../../src/scenarios/streaming/solution.ts'

const inPython = (project: Project): Project => ({ ...project, language: 'python' })

/** A design whose code is still the starting code. */
function untouched(project: Project): Project {
  return {
    ...project,
    nodes: project.nodes.map((node) => {
      const copy = { ...node }
      delete copy.code
      delete copy.python
      return copy
    }),
  }
}

const app = (project: Project) => project.nodes.find((node) => node.id === 'app')!

describe('the language of a design', () => {
  it('is JavaScript unless it says otherwise', () => {
    const project = referenceProject()
    expect(project.language).toBeUndefined()
    expect(buildJob(project, streaming).language).toBeUndefined()
    expect(buildProfileJob(project, streaming).language).toBeUndefined()
  })

  it('is saved with the project, and only a known one is read', () => {
    const saved = JSON.parse(JSON.stringify(inPython(referenceProject()))) as object
    const result = parseProject(saved)
    expect(result.ok && result.project.language).toBe('python')
    expect(result.ok && app(result.project).python).toContain('async def handle')
    expect(parseProject({ ...saved, language: 'go' }).ok).toBe(false)
  })

  it('decides which code runs, keeping the other', () => {
    const project = referenceProject()
    const python = inPython(project)
    expect(codeFor(app(project), streaming, project)).toBe(app(project).code)
    expect(codeFor(app(python), streaming, python)).toBe(app(python).python)
    expect(buildJob(python, streaming).language).toBe('python')
    expect(buildProfileJob(python, streaming).language).toBe('python')
  })

  it('has its own starting code, also for what takes work from a queue', () => {
    const project = inPython(untouched(referenceProject()))
    expect(codeFor(app(project), streaming, project)).toBe(streaming.python.starterCode['app-server'])

    const withQueue = inPython(untouched(shopProject()))
    const queue = withQueue.nodes.find((node) => node.type === 'queue')!
    const worker = withQueue.edges.find((edge) => edge.from === queue.id)!.to
    const consumer = withQueue.nodes.find((node) => node.id === worker)!
    expect(codeFor(consumer, shop, withQueue)).toBe(shop.python.consumerCode)
  })

  it('has its own eviction code for a cache that runs yours', () => {
    const project = referenceProject()
    const cache = project.nodes.find((node) => node.id === 'cache')!
    cache.params.aws = { ...cache.params.aws, eviction: 'own' }
    expect(buildProfileJob(project, streaming).policies!.caches[0]!.code).toContain(
      'function createCache',
    )
    expect(buildProfileJob(inPython(project), streaming).policies!.caches[0]!.code).toContain(
      'def create_cache',
    )
  })
})
