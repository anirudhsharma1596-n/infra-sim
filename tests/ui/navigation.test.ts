import { describe, expect, it } from 'vitest'
import { componentTypes } from '../../src/catalog/types.ts'
import { labIds } from '../../src/engine/labs/index.ts'
import { scenarioIds } from '../../src/scenarios/index.ts'
import { canvasRoute, hrefOf, parseRoute } from '../../src/ui/nav/route.ts'
import { catalogue, groupOf, sections } from '../../src/ui/nav/sections.ts'

describe('the boxes beside the canvas', () => {
  it('lists every component that can be added, once', () => {
    const listed = sections.flatMap((section) => section.components)
    const addable = componentTypes.filter((type) => type !== 'users')

    expect([...listed].sort()).toEqual([...addable].sort())
  })

  it('colours a box by the menu it is in', () => {
    expect(groupOf('users')).toBe('users')
    expect(groupOf('app-server')).toBe('cloud')
    expect(groupOf('cassandra')).toBe('databases')
    // It is a database underneath, but it is found in AI Infra.
    expect(groupOf('vector-db')).toBe('ai')
    for (const type of componentTypes.filter((type) => type !== 'users')) {
      expect(groupOf(type), type).not.toBe('users')
    }
  })

  it('has the menus in the agreed order', () => {
    expect(sections.map((section) => section.title)).toEqual([
      'Cloud',
      'Databases',
      'AI Infra',
      'DSA components',
    ])
  })
})

describe('the Problems page', () => {
  it('lists every challenge and lab, and the DSA canvas, once', () => {
    const listed = catalogue.flatMap((group) => group.problems.map((problem) => problem.route))

    expect([...listed].sort()).toEqual([...scenarioIds, ...labIds, 'dsa'].sort())
  })

  it('groups them in this order', () => {
    expect(catalogue.map((group) => group.title)).toEqual([
      'System design',
      'AI',
      'Distributed systems',
      'DSA',
    ])
  })
})

describe('the address of a screen', () => {
  it('opens the lab it names', () => {
    for (const id of labIds) expect(parseRoute(`#/lab/${id}`)).toBe(id)
  })

  it('opens each challenge’s canvas', () => {
    for (const id of scenarioIds) {
      expect(canvasRoute(id)).toBe(id)
      expect(parseRoute(hrefOf(canvasRoute(id)))).toBe(id)
    }
    expect(hrefOf('streaming')).toBe('#/streaming')
    expect(hrefOf('blank')).toBe('#/blank')
    expect(parseRoute('#/dsa')).toBe('dsa')
  })

  it('opens the Problems page at the start, and for anything else', () => {
    for (const hash of ['', '#', '#/', '#/lab/unknown', '#/other']) {
      expect(parseRoute(hash)).toBe('problems')
    }
  })
})
