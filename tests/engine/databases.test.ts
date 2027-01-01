// PostgreSQL, MongoDB and Cassandra: their sizes, what breaks when a server
// stops, and that the streaming service works with any of them.
import { describe, expect, it } from 'vitest'
import { setupOf } from '../../src/catalog/setup.ts'
import { isDatabase, type ComponentType } from '../../src/catalog/types.ts'
import { capacityOf, createCluster } from '../../src/engine/load/cluster.ts'
import { buildLoadInput, buildProfileJob } from '../../src/engine/load/job.ts'
import { runProfile } from '../../src/engine/load/profile.ts'
import { runLoad } from '../../src/engine/load/run.ts'
import type { LoadInput, NodeModel, Side, Topology, Variant, Visit } from '../../src/engine/load/types.ts'
import { VirtualClock } from '../../src/engine/logic/clock.ts'
import { buildJob } from '../../src/engine/logic/job.ts'
import { judge } from '../../src/engine/logic/judge.ts'
import { runLogic } from '../../src/engine/logic/run.ts'
import { route } from '../../src/engine/network.ts'
import type { Failure, Project, ProjectNode } from '../../src/engine/project.ts'
import { lineOf, loadHandler } from '../../src/sandbox/compile.ts'
import { streaming } from '../../src/scenarios/streaming/index.ts'
import { referenceProject } from '../../src/scenarios/streaming/solution.ts'

type Cluster = Extract<NodeModel, { kind: 'cluster' }>
type Of<E extends Topology['engine']> = Extract<Topology, { engine: E }>

const postgres = (changes: Partial<Of<'postgres'>> = {}): Of<'postgres'> => ({
  engine: 'postgres',
  replicas: 0,
  standby: false,
  zones: 1,
  failoverS: 5,
  maxConnections: 1000,
  connectionsPerServer: 10,
  callers: [],
  ...changes,
})

const mongodb = (changes: Partial<Of<'mongodb'>> = {}): Of<'mongodb'> => ({
  engine: 'mongodb',
  shards: 1,
  copies: 3,
  zones: 1,
  electionS: 5,
  majorityWrites: true,
  ...changes,
})

const cassandra = (changes: Partial<Of<'cassandra'>> = {}): Of<'cassandra'> => ({
  engine: 'cassandra',
  nodes: 3,
  copies: 3,
  readNeeds: 2,
  writeNeeds: 2,
  zones: 1,
  ...changes,
})

/** Each server takes one request at a time, 10 ms each: 100 a second. */
const model = (topology: Topology): Cluster => ({
  kind: 'cluster',
  readMs: 10,
  writeMs: 10,
  spread: 0,
  queueMax: 0,
  atOnce: 1,
  topology,
})

const visit = (component: string, stages: Visit[][] = [], changes: Partial<Visit> = {}): Visit => ({
  component,
  side: 'read',
  rejected: false,
  stages,
  ...changes,
})

/** One call to the database, answered or turned away. */
function dbCall(side: Side = 'read', key?: string): Variant[] {
  const decision = (ok: boolean) => ({
    kind: 'call' as const,
    component: 'db',
    side,
    ok,
    ...(key && { key }),
  })
  const to = (rejected: boolean) => visit('db', [], { side, rejected, ...(key && { key }) })
  return [
    { decisions: [decision(true)], root: visit('users', [[to(false)]]), ok: true },
    { decisions: [decision(false)], root: visit('users', [[to(true)]]), ok: false },
  ]
}

function input(
  models: Record<string, NodeModel>,
  variants: Variant[],
  { rps = 10, durationS = 40, failures = [] as Failure[] } = {},
): LoadInput {
  return {
    seed: 1,
    traffic: { rps, mix: { only: 1 }, durationS, pattern: 'steady' },
    nodes: Object.keys(models).map((id) => ({ id, name: id })),
    models,
    profiles: [{ name: 'only', groups: [], error: null, variants }],
    requests: [{ name: 'only', label: 'Requests', p99Ms: 500 }],
    audience: { videos: 1, users: 1, skew: 0.8 },
    maxErrorRate: 0.001,
    hopMs: 0,
    timeoutMs: 60_000,
    failures,
  }
}

const load = (topology: Topology, options: Parameters<typeof input>[2] & { side?: Side; key?: string } = {}) =>
  runLoad(input({ db: model(topology) }, dbCall(options.side, options.key), options))

const kill = (atS = 10, forS = 20): Failure => ({ kind: 'kill-server', target: 'db', atS, forS })

const errorsAt = (result: ReturnType<typeof runLoad>, second: number) =>
  result.ticks[second]!.errorRate

/** The seconds of the run with any errors, as [first, last]. */
function broken(result: ReturnType<typeof runLoad>): [number, number] | null {
  const seconds = result.ticks.filter((tick) => tick.errorRate > 1e-6).map((tick) => tick.second)
  return seconds.length ? [seconds[0]!, seconds.at(-1)!] : null
}

const events = (result: ReturnType<typeof runLoad>) => result.events.map((event) => event.text)

/** Runs a cluster second by second and gives the last one. */
function upTo(cluster: ReturnType<typeof createCluster>, second: number, from = 0) {
  let snapshot = cluster.at(from)
  for (let s = from + 1; s <= second; s++) snapshot = cluster.at(s)
  return snapshot
}

const share = (lost: number[]) => lost.reduce((sum, value) => sum + value, 0) / lost.length

describe('Cassandra: consistency decides what a stopped node breaks', () => {
  const stopped = (topology: Topology, count = 1) => {
    const cluster = createCluster(topology)
    for (let i = 0; i < count; i++) cluster.kill(0, 100)
    return upTo(cluster, 1)
  }

  it('QUORUM survives one of three copies being gone, ALL does not', () => {
    expect(share(stopped(cassandra()).read.lost)).toBe(0)
    const all = stopped(cassandra({ readNeeds: 3, writeNeeds: 3 }))
    expect(share(all.read.lost)).toBe(1)
    expect(share(all.write.lost)).toBe(1)
  })

  it('ONE survives two of three, QUORUM does not', () => {
    expect(share(stopped(cassandra({ readNeeds: 1 }), 2).read.lost)).toBe(0)
    expect(share(stopped(cassandra(), 2).read.lost)).toBe(1)
  })

  it('only the keys with a copy on the node are affected', () => {
    // 3 of the 6 key ranges have a copy on any one node.
    expect(share(stopped(cassandra({ nodes: 6, readNeeds: 3 })).read.lost)).toBe(0.5)
  })

  it('keeps a copy in each zone, so a lost zone takes only one', () => {
    const cluster = createCluster(cassandra({ nodes: 6, zones: 3, readNeeds: 2, writeNeeds: 3 }))
    expect(cluster.loseZone(0, 0, 100)).toBe(2)
    const snapshot = upTo(cluster, 1)
    expect(share(snapshot.read.lost)).toBe(0)
    expect(share(snapshot.write.lost)).toBe(1)
    expect(snapshot).toMatchObject({ up: 4, of: 6 })
  })

  it('in a load run, fails nothing at QUORUM and everything at ALL', () => {
    const quorum = load(cassandra(), { failures: [kill()] })
    expect(broken(quorum)).toBeNull()

    const all = load(cassandra({ readNeeds: 3 }), { failures: [kill()] })
    expect(broken(all)).toEqual([10, 29])
    expect(errorsAt(all, 15)).toBe(1)
    expect(events(all).join(' ')).toContain('can’t answer 100% of reads')
  })

  it('a stronger level costs capacity', () => {
    expect(capacityOf(model(cassandra({ readNeeds: 1 })))).toEqual({ reads: 300, writes: 100 })
    expect(capacityOf(model(cassandra()))).toEqual({ reads: 150, writes: 100 })
    expect(errorsAt(load(cassandra(), { rps: 200 }), 20)).toBeCloseTo(0.25, 2)
  })
})

describe('PostgreSQL', () => {
  it('read replicas add room for reads, not for writes', () => {
    expect(errorsAt(load(postgres(), { rps: 250 }), 20)).toBeCloseTo(0.6, 2)
    expect(errorsAt(load(postgres({ replicas: 2 }), { rps: 250 }), 20)).toBe(0)
    expect(errorsAt(load(postgres({ replicas: 2 }), { rps: 250, side: 'write' }), 20)).toBeCloseTo(
      0.6,
      2,
    )
  })

  it('without a standby, writes fail until the primary is back', () => {
    const result = load(postgres({ replicas: 1 }), { side: 'write', failures: [kill()] })
    expect(broken(result)).toEqual([10, 29])
  })

  it('without a standby, replicas go on answering reads', () => {
    expect(broken(load(postgres({ replicas: 1 }), { failures: [kill()] }))).toBeNull()
    expect(broken(load(postgres(), { failures: [kill()] }))).toEqual([10, 29])
  })

  it('a standby takes over after the failover time', () => {
    const result = load(postgres({ standby: true, zones: 2 }), {
      side: 'write',
      failures: [kill()],
    })
    expect(broken(result)).toEqual([10, 14])
    expect(events(result).join(' ')).toContain('standby takes over')
  })

  it('does not claim a standby took over when the primary was back first', () => {
    const result = load(postgres({ standby: true, zones: 2, failoverS: 30 }), {
      side: 'write',
      failures: [kill(10, 5)],
    })
    expect(broken(result)).toEqual([10, 14])
    expect(events(result).join(' ')).not.toContain('took over')
    expect(events(result).join(' ')).toContain('was back before its standby could take over')
  })

  it('names only the side that fails', () => {
    const result = load(postgres({ replicas: 1 }), { failures: [kill()] })
    expect(events(result)).toContain('db can’t answer 100% of writes.')
  })

  it('stops the primary first, then a replica', () => {
    const cluster = createCluster(postgres({ replicas: 1 }))
    expect(cluster.kill(0, 100)).toBe('primary')
    expect(cluster.kill(0, 100)).toBe('secondary')
    expect(cluster.kill(0, 100)).toBeNull()
    expect(share(upTo(cluster, 1).read.lost)).toBe(1)
  })

  it('refuses calls once app servers hold all its connections', () => {
    const app: NodeModel = {
      kind: 'pool',
      instances: 2,
      servers: 100,
      serviceMs: 1,
      spread: 0,
      queueMax: 0,
      memoryItems: 0,
      fleet: { max: 0, zones: 1, startS: 10, scaleAt: 0.7, balancer: null },
    }
    const db = model(postgres({ maxConnections: 100, connectionsPerServer: 80, callers: ['app'] }))
    const call = (ok: boolean) => ({ kind: 'call' as const, component: 'db', side: 'read' as const, ok })
    const path = (rejected: boolean) =>
      visit('users', [[visit('app', [[visit('db', [], { rejected })]])]])
    const result = runLoad(
      input({ app, db }, [
        { decisions: [call(true)], root: path(false), ok: true },
        { decisions: [call(false)], root: path(true), ok: false },
      ]),
    )

    // Two servers want 160 connections and get 100.
    expect(errorsAt(result, 20)).toBeCloseTo(60 / 160, 6)
    expect(events(result).join(' ')).toContain('160 connections')
    expect(result.bottleneck).toMatchObject({ component: 'db' })
    expect(result.bottleneck.text).toContain('connections')
  })
})

describe('MongoDB', () => {
  it('elects a new primary, and the shard waits while it does', () => {
    const result = load(mongodb(), { failures: [kill()] })
    expect(broken(result)).toEqual([10, 14])
    expect(events(result).join(' ')).toContain('elects another')
  })

  it('with one copy, waits for the server to come back', () => {
    expect(broken(load(mongodb({ copies: 1 }), { failures: [kill()] }))).toEqual([10, 29])
  })

  it('cannot elect without most of the copies', () => {
    const cluster = createCluster(mongodb())
    cluster.kill(0, 100)
    cluster.kill(0, 100)
    expect(share(upTo(cluster, 60).write.lost)).toBe(1)
  })

  it('a stopped primary is one shard’s problem', () => {
    const result = load(mongodb({ shards: 4 }), { failures: [kill()] })
    expect(errorsAt(result, 12)).toBeCloseTo(0.25, 6)
  })

  it('more shards make room for many keys', () => {
    expect(errorsAt(load(mongodb({ shards: 4 }), { rps: 300 }), 20)).toBe(0)
  })

  it('more shards do not help one key that every request shares', () => {
    const result = load(mongodb({ shards: 4 }), { rps: 150, key: 'catalog' })
    expect(errorsAt(result, 20)).toBeCloseTo(1 / 3, 2)
    expect(result.bottleneck.text).toContain('One shard of db is overloaded')
  })

  it('warns that write concern 1 can lose writes when a primary stops', () => {
    const result = load(mongodb({ majorityWrites: false }), { failures: [kill()] })
    expect(events(result).join(' ')).toContain('may be lost')
  })
})

const node = (id: string, type: ComponentType, aws: Record<string, unknown> = {}): ProjectNode => ({
  id,
  type,
  x: 0,
  y: 0,
  params: { aws, azure: {} },
})

function setup(type: ComponentType, aws: Record<string, unknown> = {}, others: ProjectNode[] = []) {
  const own = node('db', type, aws)
  const project = { ...streaming.createProject(), nodes: [own, ...others], edges: [] }
  const result = setupOf(project, own)
  if (result.model?.kind !== 'cluster') throw new Error('Not a cluster')
  return { ...result, model: result.model }
}

const hourly = (charges: ReturnType<typeof setup>['charges']) =>
  charges.flatMap((charge) =>
    charge.kind === 'hourly' ? [[charge.units, charge.usdPerHour.value]] : [],
  )
const stored = (charges: ReturnType<typeof setup>['charges']) =>
  charges.flatMap((charge) =>
    charge.kind === 'storage' ? [[charge.gb, charge.usdPerGbMonth.value]] : [],
  )

describe('settings of the new databases', () => {
  it('PostgreSQL starts as one db.t4g.medium with no spare', () => {
    const { model, charges, promise } = setup('postgres')
    expect(capacityOf(model)).toEqual({ reads: 1600, writes: 800 })
    expect(model.topology).toMatchObject({ maxConnections: 450, connectionsPerServer: 20 })
    expect(hourly(charges)).toEqual([[1, 0.065]])
    expect(stored(charges)).toEqual([[10, 0.115]])
    expect(promise!.value).toBe(0.995)
  })

  it('a standby costs the two-zone price, replicas the one-zone price', () => {
    const { model, charges, promise } = setup('postgres', { standby: true, replicas: 2 })
    expect(capacityOf(model).reads).toBe(4800)
    expect(hourly(charges)).toEqual([
      [1, 0.129],
      [2, 0.065],
    ])
    expect(stored(charges)).toEqual([
      [10, 0.23],
      [20, 0.115],
    ])
    expect(promise!.value).toBe(0.9995)
  })

  it('MongoDB starts as one shard of three copies that waits for most of them', () => {
    const { model, charges, warnings } = setup('mongodb')
    expect(capacityOf(model)).toEqual({ reads: 1600, writes: 800 })
    expect(hourly(charges)).toEqual([[3, 0.0418]])
    expect(stored(charges)).toEqual([[30, 0.08]])
    expect(warnings).toEqual([])
  })

  it('write concern 1 is quicker, and shards multiply room and cost', () => {
    const { model, charges, warnings } = setup('mongodb', { writeConcern: '1', shards: 3 })
    expect(capacityOf(model)).toEqual({ reads: 4800, writes: 3000 })
    expect(hourly(charges)).toEqual([[9, 0.0418]])
    expect(warnings).toEqual([expect.stringContaining('lost')])
  })

  it('Cassandra starts as three nodes, three copies and QUORUM', () => {
    const { model, charges, warnings } = setup('cassandra')
    expect(model.topology).toMatchObject({ nodes: 3, copies: 3, readNeeds: 2, writeNeeds: 2 })
    expect(capacityOf(model).reads).toBeCloseTo(2000, 6)
    expect(hourly(charges)).toEqual([[3, 0.0418]])
    expect(warnings).toEqual([])
  })

  it('warns when a read can miss the latest write', () => {
    const { warnings } = setup('cassandra', { readLevel: 'one', writeLevel: 'one' })
    expect(warnings).toEqual([expect.stringContaining('miss the latest write')])
  })

  it('cannot keep more copies than there are nodes', () => {
    const { model, warnings } = setup('cassandra', { nodes: 2, copies: 3, readLevel: 'all' })
    expect(model.topology).toMatchObject({ copies: 2, readNeeds: 2 })
    expect(warnings).toEqual([expect.stringContaining('2 nodes')])
  })
})

const host = () => ({
  clock: new VirtualClock(),
  nextTurn: () => new Promise<void>((resolve) => setImmediate(resolve)),
  load: loadHandler,
  lineOf,
})

/** The reference solution with another database in DynamoDB's place. */
function withDatabase(type: ComponentType): Project {
  const project = referenceProject()
  project.nodes.find((item) => item.id === 'db')!.type = type
  return project
}

const newTypes = ['postgres', 'mongodb', 'cassandra'] as const

describe('the streaming service on the new databases', () => {
  it.each(newTypes)('passes all seven tests on %s', async (type) => {
    const runs = await runLogic(buildJob(withDatabase(type), streaming), host())
    const failed = streaming.tests.filter((test, i) => !judge(test, runs[i]!).passed)
    expect(failed.map((test) => test.name)).toEqual([])
  })

  it.each(newTypes)('runs a load test on %s', async (type) => {
    const project = withDatabase(type)
    const profiles = await runProfile(buildProfileJob(project, streaming), host())
    const result = runLoad(buildLoadInput(project, streaming, profiles))

    expect(result.errors).toEqual([])
    expect(result.summary.errorRate).toBeLessThan(0.001)
    expect(result.cost!.totalUsd).toBeGreaterThan(0)
    expect(result.summary.nodes.db!.peakArrivals).toBeGreaterThan(0)
  })

  it('marks a database key that every request shares, and no other', async () => {
    const profiles = await runProfile(buildProfileJob(withDatabase('mongodb'), streaming), host())
    const visits = (v: Visit): Visit[] => [v, ...v.stages.flat().flatMap(visits)]
    const keys = (name: string) =>
      new Set(
        profiles
          .find((item) => item.name === name)!
          .variants.flatMap((variant) => visits(variant.root))
          .filter((item) => item.component === 'db')
          .map((item) => item.key),
      )

    expect(keys('catalog')).toEqual(new Set(['catalog']))
    // The history read is per user. 'popular', for when the AI is away, is shared.
    expect(keys('recommend')).toContain(undefined)
    expect([...keys('recommend')]).not.toContain('history:alice')
  })

  it('private app servers reach them without a NAT gateway', () => {
    for (const type of newTypes) {
      const project = withDatabase(type)
      const design = {
        nodes: project.nodes,
        edges: project.edges,
        network: { id: 'vpc', appPrivate: true, nat: 'none' as const, endpoints: false },
      }
      expect(route(design, 'app', 'db')).toEqual({ ok: true })
    }
  })

  it('counts all four as databases', () => {
    expect(['database', ...newTypes].every((type) => isDatabase(type as ComponentType))).toBe(true)
    expect(isDatabase('cache')).toBe(false)
  })
})
