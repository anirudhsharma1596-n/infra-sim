import { describe, expect, it } from 'vitest'
import { componentTypes } from '../../src/catalog/types.ts'
import { labIds } from '../../src/engine/labs/index.ts'
import { scenarioIds } from '../../src/scenarios/index.ts'
import { canvasRoute, hrefOf, parseRoute } from '../../src/ui/nav/route.ts'
import { groupOf, sections } from '../../src/ui/nav/sections.ts'

describe('the sidebar', () => {
  it('lists every component that can be added, once', () => {
    const listed = sections.flatMap((section) => section.components ?? [])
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
      'System Design',
      'Distributed Systems',
      'DSA',
    ])
  })
})

describe('the address of a screen', () => {
  it('opens the blank canvas', () => {
    expect(parseRoute('#/blank')).toBe('blank')
  })

  it('opens the lab it names', () => {
    for (const id of labIds) expect(parseRoute(`#/lab/${id}`)).toBe(id)
  })

  it('opens each challenge’s canvas', () => {
    for (const id of scenarioIds) expect(parseRoute(hrefOf(canvasRoute(id)))).toBe(canvasRoute(id))
    expect(canvasRoute('shop')).toBe('shop')
    expect(canvasRoute('streaming')).toBe('canvas')
  })

  it('has a way to every lab and challenge from the sidebar', () => {
    const listed = sections
      .flatMap((section) => [...(section.problems ?? []), ...(section.screens ?? [])])
      .map((item) => item.route)

    expect([...listed].sort()).toEqual([...scenarioIds.map(canvasRoute), ...labIds].sort())
  })

  it('opens the canvas for anything else', () => {
    for (const hash of ['', '#', '#/', '#/lab/unknown', '#/other']) {
      expect(parseRoute(hash)).toBe('canvas')
    }
  })
})
