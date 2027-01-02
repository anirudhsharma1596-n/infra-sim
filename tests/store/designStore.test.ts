import { beforeEach, describe, expect, it } from 'vitest'
import { example as dsaExample } from '../../src/dsa/engine/examples.ts'
import { streaming } from '../../src/scenarios/streaming/index.ts'
import { useDesignStore } from '../../src/store/designStore.ts'

const store = () => useDesignStore.getState()
const ids = () => store().project.nodes.map((node) => node.id)

beforeEach(() => store().load(streaming.createProject()))

describe('undo and redo', () => {
  it('steps back and forward again', () => {
    store().add('cdn', { x: 200, y: 0 })
    store().undo()
    expect(ids()).toEqual(['users'])
    store().redo()
    expect(ids()).toEqual(['users', 'cdn'])
  })

  it('forgets the redo steps after a new change', () => {
    store().add('cdn', { x: 200, y: 0 })
    store().undo()
    store().add('cache', { x: 200, y: 0 })
    expect(store().future).toEqual([])
  })

  it('treats a whole drag as one step', () => {
    store().add('cdn', { x: 200, y: 0 })
    const steps = store().past.length

    store().move([{ id: 'cdn', x: 220, y: 10 }], true)
    store().move([{ id: 'cdn', x: 260, y: 30 }], true)
    store().move([{ id: 'cdn', x: 260, y: 30 }], false)

    expect(store().past).toHaveLength(steps + 1)
    store().undo()
    expect(store().project.nodes[1]).toMatchObject({ x: 200, y: 0 })
  })

  it('records nothing for a drag that ends where it began', () => {
    store().add('cdn', { x: 200, y: 0 })
    const steps = store().past.length
    store().move([{ id: 'cdn', x: 250, y: 0 }], true)
    store().move([{ id: 'cdn', x: 200, y: 0 }], false)
    expect(store().past).toHaveLength(steps)
  })

  it('can take back an import', () => {
    const imported = streaming.createProject()
    imported.nodes.push({
      id: 'ai',
      type: 'ai-model',
      x: 0,
      y: 200,
      params: { aws: {}, azure: {} },
    })
    store().replace(imported)
    store().undo()
    expect(ids()).toEqual(['users'])
  })
})

describe('code', () => {
  const code = () => store().project.nodes.find((node) => node.id === 'app')?.code

  beforeEach(() => store().add('app-server', { x: 200, y: 0 }))

  it('is kept when a canvas change is undone or redone', () => {
    store().add('cache', { x: 400, y: 0 })
    store().setCode('app', 'typed after the cache was added')
    store().undo()
    expect(ids()).toEqual(['users', 'app'])
    expect(code()).toBe('typed after the cache was added')
  })

  it('comes back with a component whose removal is undone', () => {
    store().setCode('app', 'mine')
    store().remove(['app'], [])
    store().undo()
    expect(code()).toBe('mine')
  })

  it('goes back to what it was when an import is undone', () => {
    store().setCode('app', 'mine')
    const imported = structuredClone(store().project)
    imported.nodes[1]!.code = 'from a file'
    store().replace(imported)
    store().undo()
    expect(code()).toBe('mine')
    store().redo()
    expect(code()).toBe('from a file')
  })

  it('leaves nothing to redo once you type', () => {
    store().add('cache', { x: 400, y: 0 })
    store().undo()
    store().setCode('app', 'new work')
    expect(store().future).toEqual([])
  })

  it('can be marked as looked over', () => {
    const imported = structuredClone(store().project)
    Object.assign(imported.nodes[1]!, { code: 'from a file', unreviewed: true })
    store().replace(imported)
    store().markReviewed()
    expect(store().project.nodes[1]).not.toHaveProperty('unreviewed')
  })
})

describe('a DSA component', () => {
  const algo = () => store().project.nodes.find((node) => node.id === 'algo')!
  const theirs = { ...dsaExample('twosum'), name: 'Two sum' }
  const mine = { ...dsaExample('sum'), name: 'Two sum' }

  it('takes a newer version as one undo step', () => {
    store().add('algorithm', { x: 200, y: 0 }, {}, theirs)
    store().setAlgorithm('algo', mine)
    expect(algo().algorithm).toEqual(mine)
    store().undo()
    expect(algo().algorithm).toEqual(theirs)
    store().redo()
    expect(algo().algorithm).toEqual(mine)
  })

  it('from a file still has to be asked about after undoing to it', () => {
    store().add('algorithm', { x: 200, y: 0 }, {}, theirs)
    const imported = structuredClone(store().project)
    Object.assign(imported.nodes[1]!, { unreviewed: true })
    store().replace(imported)

    store().setAlgorithm('algo', mine)
    expect(algo()).not.toHaveProperty('unreviewed')
    store().undo()
    expect(algo()).toMatchObject({ algorithm: theirs, unreviewed: true })
    store().redo()
    expect(algo()).not.toHaveProperty('unreviewed')
  })
})

describe('code in two languages', () => {
  const app = () => store().project.nodes.find((node) => node.id === 'app')!

  it('keeps what was written in each', () => {
    store().add('app-server', { x: 200, y: 0 })
    store().setCode('app', 'in javascript')
    store().setLanguage('python')
    store().setCode('app', 'in python')
    store().setLanguage('javascript')
    expect(app()).toMatchObject({ code: 'in javascript', python: 'in python' })
  })

  it('stays, as does the language, when a canvas change is undone', () => {
    store().add('app-server', { x: 200, y: 0 })
    store().add('cdn', { x: 200, y: 100 })
    store().setLanguage('python')
    store().setCode('app', 'in python')
    store().undo()
    expect(store().project.language).toBe('python')
    expect(app().python).toBe('in python')
  })
})

describe('traffic', () => {
  it('is changed without adding an undo step', () => {
    store().setTraffic({ rps: 100 })
    expect(store().project.traffic).toMatchObject({ rps: 100, durationS: 60 })
    expect(store().past).toEqual([])
  })

  it('is kept when a canvas change is undone', () => {
    store().add('cache', { x: 400, y: 0 })
    store().setTraffic({ rps: 100 })
    store().undo()
    expect(store().project.traffic.rps).toBe(100)
  })
})

describe('a refused connection', () => {
  it('says why and records no step', () => {
    store().add('database', { x: 200, y: 0 })
    const steps = store().past.length
    store().connect('users', 'db')
    expect(store().notice).toBe(
      'Users can only call the CDN, the API gateway, a load balancer, a rate limiter or a WebSocket, not Database.',
    )
    expect(store().project.edges).toEqual([])
    expect(store().past).toHaveLength(steps)
  })

  it('stops showing once something else succeeds', () => {
    store().add('database', { x: 200, y: 0 })
    store().connect('users', 'db')
    store().add('cdn', { x: 200, y: 200 })
    expect(store().notice).toBeNull()
  })
})

describe('the selection', () => {
  it('forgets a component once it is gone, by deleting or by undo', () => {
    store().add('cdn', { x: 200, y: 0 })
    store().add('cache', { x: 400, y: 0 })
    store().selectOnly('cdn')
    store().remove(['cdn'], [])
    expect(store().selectedNodes).toEqual([])

    store().selectOnly('cache')
    store().undo()
    store().undo()
    expect(ids()).toEqual(['users', 'cdn'])
    expect(store().selectedNodes).toEqual([])
  })
})

describe('settings and failures', () => {
  it('makes a setting one undo step, and keeps failures through it', () => {
    store().add('app-server', { x: 200, y: 0 })
    store().setParam('app', 'instances', 5)
    store().setFailures([{ kind: 'kill-server', target: 'app', atS: 10, forS: 5 }])
    store().undo()

    expect(store().project.nodes[1]!.params.aws).toEqual({})
    expect(store().project.failures).toHaveLength(1)
    store().redo()
    expect(store().project.nodes[1]!.params.aws).toEqual({ instances: 5 })
  })
})
