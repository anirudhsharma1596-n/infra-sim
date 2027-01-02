import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { example as dsaExample } from '../../src/dsa/engine/examples.ts'
import { addNode } from '../../src/engine/design.ts'
import { referenceProject as orders } from '../../src/scenarios/orders/solution.ts'
import { referenceProject as payments } from '../../src/scenarios/payments/solution.ts'
import { referenceProject as tickets } from '../../src/scenarios/tickets/solution.ts'
import { referenceProject as clicks } from '../../src/scenarios/clicks/solution.ts'
import { referenceProject as livechat } from '../../src/scenarios/livechat/solution.ts'
import { referenceProject as shop } from '../../src/scenarios/ecommerce/solution.ts'
import { referenceProject as chatbot } from '../../src/scenarios/chatbot/solution.ts'
import { referenceProject as shortener } from '../../src/scenarios/shortener/solution.ts'
import { referenceProject } from '../../src/scenarios/streaming/solution.ts'
import { readProjectFile } from '../../src/store/files.ts'

const file = (data: unknown) => new File([JSON.stringify(data)], 'project.json')

describe('readProjectFile', () => {
  it('marks every piece of imported code, whatever the file claims', async () => {
    const project = referenceProject()
    Object.assign(project.nodes.find((node) => node.id === 'app')!, { unreviewed: false })

    const result = await readProjectFile(file(project))

    if (!result.ok) throw new Error(result.reason)
    const marked = result.project.nodes.filter((node) => node.unreviewed).map((node) => node.id)
    expect(marked).toEqual(['gateway', 'cdn', 'app'])
  })

  it('marks imported Python too', async () => {
    const project = referenceProject()
    const cdn = project.nodes.find((node) => node.id === 'cdn')!
    delete cdn.code

    const result = await readProjectFile(file(project))

    if (!result.ok) throw new Error(result.reason)
    const marked = result.project.nodes.filter((node) => node.unreviewed).map((node) => node.id)
    expect(marked).toContain('cdn')
  })

  it('marks an imported DSA component, as its blocks are code too', async () => {
    const component = { ...dsaExample('twosum'), name: 'Two sum' }
    const { project } = addNode(referenceProject(), 'algorithm', { x: 0, y: 0 }, {}, component)

    const result = await readProjectFile(file(project))

    if (!result.ok) throw new Error(result.reason)
    expect(result.project.nodes.find((node) => node.id === 'algo')!.unreviewed).toBe(true)
  })

  it.each([
    ['streaming', referenceProject],
    ['url-shortener', shortener],
    ['shop', shop],
    ['order-placed', orders],
    ['tickets-oversold', tickets],
    ['charged-twice', payments],
    ['track-every-click', clicks],
    ['live-chat', livechat],
    ['chatbot', chatbot],
  ])('has an example %s solution that matches the reference code and opens', async (name, make) => {
    const example = JSON.parse(readFileSync(`examples/${name}-solution.json`, 'utf8'))

    expect(example).toEqual(make())
    expect((await readProjectFile(file(example))).ok).toBe(true)
  })
})
