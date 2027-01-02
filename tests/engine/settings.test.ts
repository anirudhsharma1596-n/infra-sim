import { describe, expect, it } from 'vitest'
import * as facts from '../../src/catalog/facts/aws.ts'
import type { Fact } from '../../src/catalog/facts/types.ts'
import { settings, valuesOf } from '../../src/catalog/settings.ts'
import { setupOf } from '../../src/catalog/setup.ts'
import { componentTypes, type ComponentType } from '../../src/catalog/types.ts'
import type { Project, ProjectNode } from '../../src/engine/project.ts'
import { streaming } from '../../src/scenarios/streaming/index.ts'

const node = (id: string, type: ComponentType, aws: Record<string, unknown> = {}): ProjectNode => ({
  id,
  type,
  x: 0,
  y: 0,
  params: { aws, azure: {} },
})

function setup(
  type: ComponentType,
  aws: Record<string, unknown> = {},
  others: ProjectNode[] = [],
  edges: Project['edges'] = [],
) {
  const own = node('it', type, aws)
  const project = { ...streaming.createProject(), nodes: [own, ...others], edges }
  return setupOf(project, own)
}

function pool(...args: Parameters<typeof setup>) {
  const { model } = setup(...args)
  if (model?.kind !== 'pool') throw new Error('Not a pool')
  return model
}

function limit(...args: Parameters<typeof setup>) {
  const { model } = setup(...args)
  if (model?.kind !== 'limit') throw new Error('Not a limit')
  return model
}

describe('untouched settings give the sizes M3 used', () => {
  it('two app servers of 16 requests each, holding 10,000 items', () => {
    expect(pool('app-server')).toMatchObject({
      instances: 2,
      servers: 32,
      serviceMs: 10,
      queueMax: 500,
      memoryItems: 10_000,
    })
  })

  it('a database of 1,000 reads and 500 writes a second', () => {
    expect(limit('database')).toMatchObject({ readRps: 1000, writeRps: 500 })
  })

  it('a cache of 100,000 items, a CDN and storage', () => {
    expect(pool('cache')).toMatchObject({ servers: 100, serviceMs: 1, memoryItems: 100_000 })
    expect(pool('cdn')).toMatchObject({ servers: 1000, serviceMs: 2, memoryItems: 2000 })
    expect(pool('object-storage')).toMatchObject({ servers: 500, serviceMs: 30 })
  })

  it('an AI model of 1,000 requests a second', () => {
    expect(limit('ai-model')).toMatchObject({ readRps: 1000, serviceMs: 800 })
  })
})

describe('settings change the model', () => {
  it('a bigger instance type takes more at once and remembers more', () => {
    expect(pool('app-server', { instanceType: 'c5.xlarge', instances: 3 })).toMatchObject({
      instances: 3,
      servers: 96,
      memoryItems: 20_000,
    })
  })

  it('bigger items and weaker reads change what a capacity unit buys', () => {
    expect(limit('database', { itemKb: 10, consistency: 'eventual' })).toMatchObject({
      // 10 KB is three 4 KB units, and eventual reads cost half.
      readRps: (1000 * 2) / 3,
      writeRps: 50,
    })
  })

  it('on demand starts at what AWS says a new table can serve', () => {
    expect(limit('database', { capacityMode: 'on-demand' })).toMatchObject({
      readRps: 12_000,
      writeRps: 4000,
    })
  })

  it('an API gateway has a rate limit and a timeout', () => {
    expect(pool('api-gateway')).toMatchObject({ maxRps: 10_000, timeoutMs: 30_000 })
    expect(pool('api-gateway', { apiType: 'rest' })).toMatchObject({ timeoutMs: 29_000 })
  })

  it('a load balancer in front of every caller guards the app servers', () => {
    const lb = node('lb', 'load-balancer', { healthIntervalS: 10, algorithm: 'least-outstanding' })
    const edges = [{ from: 'lb', to: 'it' }]
    expect(pool('app-server', {}, [lb], edges).fleet!.balancer).toEqual({
      leastOutstanding: true,
      noticeS: 20,
      rejoinS: 50,
    })
    const gateway = node('gateway', 'api-gateway')
    const direct = [...edges, { from: 'gateway', to: 'it' }]
    expect(pool('app-server', {}, [lb, gateway], direct).fleet!.balancer).toBeNull()
  })

  it('a virtual network caps the zones', () => {
    const vpc = node('vpc', 'virtual-network', { zones: '2' })
    expect(pool('app-server', { zones: '3' }, [vpc]).fleet!.zones).toBe(2)
    expect(pool('app-server', { zones: '3' }).fleet!.zones).toBe(3)
  })
})

describe('values that arrive from a file', () => {
  it('are bounded, rounded and replaced when they make no sense', () => {
    const values = valuesOf('app-server', {
      instances: 1e9,
      perInstance: 'many',
      instanceType: 'x99.mega',
      maxInstances: 2.6,
      surprise: true,
    })
    expect(values).toEqual({
      instanceType: 't3.medium',
      instances: 50,
      perInstance: 16,
      maxInstances: 3,
      zones: '1',
    })
  })

  it('have a default for every setting of every component', () => {
    for (const type of componentTypes) {
      const values = valuesOf(type, {})
      expect(Object.keys(values)).toEqual(settings[type].map((param) => param.key))
      expect(Object.values(values)).not.toContain(undefined)
    }
  })
})

describe('where numbers come from', () => {
  const isFact = (value: unknown): value is Fact =>
    typeof value === 'object' && value !== null && 'estimate' in value && 'checkedOn' in value

  const all = (value: unknown): Fact[] => {
    if (isFact(value)) return [value]
    if (typeof value !== 'object' || value === null) return []
    return Object.values(value).flatMap(all)
  }

  it('every AWS figure has an official link and date, or says it is an estimate', () => {
    const found = all(facts)
    expect(found.length).toBeGreaterThan(60)
    for (const fact of found) {
      if (fact.estimate) continue
      expect(fact.source).toMatch(
        /^https:\/\/([a-z0-9-]+\.)*(aws\.amazon|amazonaws|awsstatic)\.com\//,
      )
      expect(['2027-01-01', '2027-01-02']).toContain(fact.checkedOn)
    }
  })

  it('every number shown for a component is marked the same way', () => {
    for (const type of componentTypes.filter((type) => type !== 'users')) {
      const { numbers } = setup(type)
      for (const { fact } of numbers) expect(fact.estimate || fact.source !== null).toBe(true)
      if (type !== 'virtual-network') expect(numbers.length).toBeGreaterThan(0)
    }
  })
})
