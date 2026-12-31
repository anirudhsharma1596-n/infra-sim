import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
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

  it('has an example solution that matches the reference code', () => {
    const example = readFileSync('examples/streaming-solution.json', 'utf8')
    expect(JSON.parse(example)).toEqual(referenceProject())
  })
})
