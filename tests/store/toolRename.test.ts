// Naming a tool, and undoing it without losing what was typed since.
import { beforeEach, describe, expect, it } from 'vitest'
import { exampleProject } from '../../src/scenarios/blank/example.ts'
import { useDesignStore } from '../../src/store/designStore.ts'

const store = () => useDesignStore.getState()
const nodeOf = (id: string) => store().project.nodes.find((node) => node.id === id)!

describe('a named tool in the store', () => {
  beforeEach(() => {
    store().load(exampleProject())
    store().selectOnly('tool')
  })

  it('stays selected, and undo puts the id back without losing typed code', () => {
    store().setName('tool', 'PDF generator')
    expect(store().selectedNodes).toEqual(['pdf-generator'])

    // Typed after naming it, so it uses the new id.
    store().setCode('agent', `${nodeOf('agent').code}// typed later\nsend('pdf-generator', 1)\n`)
    store().setToolDetails('pdf-generator', { description: 'Makes a PDF file' })
    store().undo()

    expect(store().selectedNodes).toEqual(['tool'])
    expect(nodeOf('tool')).not.toHaveProperty('name')
    expect(nodeOf('tool').description).toBe('Makes a PDF file')
    expect(nodeOf('agent').code).toContain("// typed later\nsend('tool', 1)")
    expect(nodeOf('agent').code).toContain("tools: ['tool']")

    store().redo()

    expect(store().selectedNodes).toEqual(['pdf-generator'])
    expect(nodeOf('pdf-generator').name).toBe('PDF generator')
    expect(nodeOf('pdf-generator').description).toBe('Makes a PDF file')
    expect(nodeOf('agent').code).toContain("send('pdf-generator', 1)")
  })

  it('refuses an id that is taken, and says why', () => {
    expect(store().changeId('tool', 'db')).toContain('already has the id')
    expect(store().past).toHaveLength(0)

    expect(store().changeId('tool', 'orders')).toBeNull()
    expect(store().past).toHaveLength(1)
    expect(store().selectedNodes).toEqual(['orders'])
  })

  it('keeps what the model is told when another change is undone', () => {
    store().add('cache', { x: 0, y: 500 })
    store().setToolDetails('tool', {
      description: 'Looks up an order',
      inputs: [{ name: 'id', type: 'string' }],
    })

    store().undo()

    expect(nodeOf('tool').description).toBe('Looks up an order')
    expect(nodeOf('tool').inputs).toEqual([{ name: 'id', type: 'string' }])
  })
})
