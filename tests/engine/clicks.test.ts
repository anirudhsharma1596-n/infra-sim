// "Track every click": the starting code loses clicks, the usual half fixes
// still fail, and under load the partitions and the keys both matter.
import { describe, expect, it } from 'vitest'
import { buildLoadInput, buildProfileJob } from '../../src/engine/load/job.ts'
import { runProfile } from '../../src/engine/load/profile.ts'
import { runLoad } from '../../src/engine/load/run.ts'
import { VirtualClock } from '../../src/engine/logic/clock.ts'
import { buildJob } from '../../src/engine/logic/job.ts'
import { judge } from '../../src/engine/logic/judge.ts'
import { runLogic } from '../../src/engine/logic/run.ts'
import type { Project } from '../../src/engine/project.ts'
import { lineOf, loadHandler } from '../../src/sandbox/compile.ts'
import { clicks } from '../../src/scenarios/clicks/index.ts'
import { referenceProject, solutionCode } from '../../src/scenarios/clicks/solution.ts'

const host = () => ({
  clock: new VirtualClock(),
  nextTurn: () => new Promise<void>((resolve) => setImmediate(resolve)),
  load: loadHandler,
  lineOf,
})

async function failed(project: Project) {
  const runs = await runLogic(buildJob(project, clicks), host())
  return clicks.tests.flatMap((test, i) => (judge(test, runs[i]!).passed ? [] : [test.id]))
}

async function load(project: Project) {
  const profiles = await runProfile(buildProfileJob(project, clicks), host())
  return runLoad(buildLoadInput(project, clicks, profiles))
}

/** The worked answer with other code, or another setting, on one box. */
function withNode(id: string, changes: { code?: string; aws?: Record<string, unknown> }): Project {
  const project = referenceProject()
  return {
    ...project,
    nodes: project.nodes.map((node) =>
      node.id === id
        ? {
            ...node,
            ...(changes.code && { code: changes.code }),
            params: { ...node.params, aws: { ...node.params.aws, ...changes.aws } },
          }
        : node,
    ),
  }
}

/** The worked answer with its front server changed. */
const withKey = (key: string) =>
  withNode('app', { code: solutionCode.app!.replace('key: req.token', key) })

describe('the starting code', () => {
  it('counts clicks, but loses them and tells nobody', async () => {
    expect(await failed(clicks.createProject())).toEqual([
      'database-down',
      'none-lost',
      'sales',
      'email-back',
      'last',
      'rebuild',
    ])
  })
})

describe('the worked answer', () => {
  it('passes every test', async () => {
    expect(await failed(referenceProject())).toEqual([])
  })

  it('keeps up with the clicks', async () => {
    const result = await load(referenceProject())

    expect(result.errors).toEqual([])
    expect(result.queues.map((queue) => [queue.reader, queue.oldestS])).toEqual([
      ['app2', 0],
      ['app3', 0],
    ])
  })
})

describe('other ways to write it', () => {
  it('without a key, a user’s clicks can be read out of order', async () => {
    expect(await failed(withKey('key: null'))).toEqual(['last'])
  })

  it('counting without noting what was counted counts a click twice', async () => {
    const careless = `async function handle(event, send) {
  const { user, page } = event.value
  const last = await send('db', { op: 'put', key: 'last:' + user, value: { page } })
  if (last.status !== 200) return last
  return await send('db', { op: 'add', key: 'page:' + page, field: 'clicks', amount: 1 })
}`

    expect(await failed(withNode('app2', { code: careless }))).toEqual(['twice'])
  })

  it('one box doing both jobs stops counting while email is down', async () => {
    const both = solutionCode.app2!.replace(
      '  const { user, page } = event.value\n',
      `  const { user, page } = event.value
  if (page === 'pricing') {
    const sent = await send('mail', { op: 'email', to: 'sales', text: user })
    if (sent.status !== 200) return sent
  }
`,
    )
    const project = withNode('app2', { code: both })
    const joined: Project = {
      ...project,
      nodes: project.nodes.filter((node) => node.id !== 'app3'),
      edges: [
        ...project.edges.filter((edge) => edge.from !== 'app3' && edge.to !== 'app3'),
        { from: 'app2', to: 'mail' },
      ],
    }

    expect(await failed(joined)).toEqual(['email-down'])
  })
})

describe('partitions and keys under load', () => {
  it('one partition falls far behind, though users see nothing', async () => {
    const result = await load(withNode('stream', { aws: { partitions: 1 } }))

    expect(result.summary.types.click!.meets).toBe(true)
    expect(result.queues[0]!.oldestS).toBeGreaterThan(30)
    expect(result.bottleneck.text).toContain('Add partitions')
  })

  it('a key made from the page sends everything to one partition', async () => {
    const result = await load(withKey('key: req.page'))

    expect(result.queues[0]!.oldestS).toBeGreaterThan(30)
    expect(result.bottleneck.text).toContain('same key')
  })
})
