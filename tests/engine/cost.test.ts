import { describe, expect, it } from 'vitest'
import { setupOf } from '../../src/catalog/setup.ts'
import type { ComponentType } from '../../src/catalog/types.ts'
import { availability } from '../../src/engine/cost/availability.ts'
import { monthlyCost, type Usage } from '../../src/engine/cost/cost.ts'
import type { RequestProfile, Variant, Visit } from '../../src/engine/load/types.ts'
import type { ProjectNode } from '../../src/engine/project.ts'
import { streaming } from '../../src/scenarios/streaming/index.ts'

const node = (type: ComponentType, aws: Record<string, unknown> = {}): ProjectNode => ({
  id: 'it',
  type,
  x: 0,
  y: 0,
  params: { aws, azure: {} },
})

const nothing: Usage = { readsPerS: 0, writesPerS: 0, toUsersKbPerS: 0, throughKbPerS: 0 }

function bill(type: ComponentType, usage: Partial<Usage> = {}, aws: Record<string, unknown> = {}) {
  const own = node(type, aws)
  const { charges } = setupOf({ ...streaming.createProject(), nodes: [own] }, own)
  const report = monthlyCost([
    { component: 'it', name: 'It', charges, usage: { ...nothing, ...usage } },
  ])
  const part = (name: string) =>
    report.lines.filter((line) => line.part === name).reduce((sum, line) => sum + line.usd, 0)
  return { ...report, part }
}

/** Seconds in the 730-hour month AWS prices with. */
const MONTH = 730 * 3600

describe('monthly cost', () => {
  it('charges servers by the hour', () => {
    expect(bill('app-server').totalUsd).toBeCloseTo(2 * 0.0418 * 730, 6)
    expect(bill('cache', {}, { replicas: 1 }).totalUsd).toBeCloseTo(2 * 0.016 * 730, 6)
  })

  it('charges the extra servers that average traffic needs', () => {
    // 2,000 a second of 10 ms each keeps 20 busy: two servers of 16 at 70% is 22.4.
    const settings = { maxInstances: 10 }
    expect(bill('app-server', { readsPerS: 2000 }, settings).totalUsd).toBeCloseTo(
      2 * 0.0418 * 730,
      6,
    )
    // 5,000 a second keeps 50 busy, which needs five.
    expect(bill('app-server', { readsPerS: 5000 }, settings).totalUsd).toBeCloseTo(
      5 * 0.0418 * 730,
      6,
    )
  })

  it('charges provisioned capacity whether it is used or not', () => {
    const { part } = bill('database')
    expect(part('servers')).toBeCloseTo((1000 * 0.00013 + 500 * 0.00065) * 730, 6)
    expect(part('storage')).toBeCloseTo(10 * 0.25, 6)
  })

  it('charges on demand by the request', () => {
    const { part } = bill(
      'database',
      { readsPerS: 100, writesPerS: 10 },
      {
        capacityMode: 'on-demand',
        consistency: 'eventual',
      },
    )
    expect(part('requests')).toBeCloseTo((100 * MONTH * 0.5 * 0.125 + 10 * MONTH * 0.625) / 1e6, 6)
    expect(part('servers')).toBe(0)
  })

  it('charges requests in tiers', () => {
    // 400 million a month: the first 333 million at $3.50, the rest at $2.80.
    const { part } = bill('api-gateway', { readsPerS: 400e6 / MONTH }, { apiType: 'rest' })
    expect(part('requests')).toBeCloseTo(333 * 3.5 + 67 * 2.8, 2)
  })

  it('charges data sent to users, in tiers', () => {
    // 20 TB a month from the CDN.
    const kbPerS = (20 * 1024 * 1024 * 1024) / MONTH
    const { part } = bill('cdn', { toUsersKbPerS: kbPerS })
    expect(part('transfer')).toBeCloseTo(10 * 1024 * 0.085 + 10 * 1024 * 0.08, 2)
  })

  it('charges storage and each read from it', () => {
    const { part } = bill('object-storage', { readsPerS: 1, toUsersKbPerS: 0 })
    expect(part('storage')).toBeCloseTo(1000 * 0.023, 6)
    expect(part('requests')).toBeCloseTo((MONTH / 1000) * 0.0004, 6)
  })

  it('charges a load balancer by the hour and by how hard it works', () => {
    // 100 requests a second of 1,000 KB: 344 GB an hour, well over the connections.
    const { totalUsd } = bill('load-balancer', { readsPerS: 100, throughKbPerS: 100_000 })
    const gbPerHour = (100_000 * 3600) / (1024 * 1024)
    expect(totalUsd).toBeCloseTo((0.0225 + gbPerHour * 0.008) * 730, 6)
  })

  it('charges NAT gateways by the hour and the GB, and says they are estimates', () => {
    const perZone = bill('virtual-network', { throughKbPerS: 100 }, { nat: 'per-zone', zones: '3' })
    const gb = (100 * MONTH) / (1024 * 1024)
    expect(perZone.totalUsd).toBeCloseTo(3 * 0.045 * 730 + gb * 0.045, 6)
    expect(perZone.lines.every((line) => line.estimate)).toBe(true)
    expect(bill('virtual-network').totalUsd).toBe(0)
  })

  it('says where each price comes from', () => {
    for (const line of bill('app-server').lines) {
      expect(line.source).toMatch(/^https:/)
      expect(line.estimate).toBe(false)
    }
  })
})

describe('availability', () => {
  const visit: Visit = { component: 'users', side: 'read', rejected: false, stages: [] }
  const call = (component: string, ok = true) =>
    ({ kind: 'call', component, side: 'read', ok }) as const
  const profile = (variants: [ReturnType<typeof call>[], boolean][]): RequestProfile => ({
    name: 'only',
    groups: [],
    error: null,
    variants: variants.map(([decisions, ok]): Variant => ({ decisions, root: visit, ok })),
  })
  const share = (item: RequestProfile, promises: Record<string, number>) =>
    availability(item, promises, new Map())

  it('multiplies parts that are all needed', () => {
    const item = profile([
      [[call('a'), call('b')], true],
      [[call('a', false)], false],
      [[call('a'), call('b', false)], false],
    ])
    expect(share(item, { a: 0.99, b: 0.9 })).toBeCloseTo(0.99 * 0.9, 12)
  })

  it('counts a fallback as answering', () => {
    const item = profile([
      [[call('ai')], true],
      [[call('ai', false), call('db')], true],
      [[call('ai', false), call('db', false)], false],
    ])
    expect(share(item, { ai: 0.9, db: 0.99 })).toBeCloseTo(1 - 0.1 * 0.01, 12)
  })

  it('counts a component called twice as one thing that is up or down', () => {
    const item = profile([
      [[call('db'), call('db')], true],
      [[call('db', false)], false],
      [[call('db'), call('db', false)], false],
    ])
    expect(share(item, { db: 0.9 })).toBeCloseTo(0.9, 12)
  })
})
