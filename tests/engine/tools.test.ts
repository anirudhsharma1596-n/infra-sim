// Tool boxes: their names and ids, what the model is told about them, how it
// picks one by its words, and the time their work takes.
import { describe, expect, it } from 'vitest'
import { setupOf } from '../../src/catalog/setup.ts'
import {
  changeId,
  displayName,
  idProblem,
  removeElements,
  setName,
} from '../../src/engine/design.ts'
import { buildLoadInput, buildProfileJob } from '../../src/engine/load/job.ts'
import { runProfile } from '../../src/engine/load/profile.ts'
import { runLoad } from '../../src/engine/load/run.ts'
import { createBuiltIn } from '../../src/engine/logic/builtins.ts'
import { VirtualClock } from '../../src/engine/logic/clock.ts'
import { buildJob, designOf } from '../../src/engine/logic/job.ts'
import { judge } from '../../src/engine/logic/judge.ts'
import { describeChoices, describePath } from '../../src/engine/logic/path.ts'
import { pickTools } from '../../src/engine/logic/pickTool.ts'
import { runLogic } from '../../src/engine/logic/run.ts'
import type { NodeOptions, ScenarioData } from '../../src/engine/logic/types.ts'
import { parseProject, type Project } from '../../src/engine/project.ts'
import { renameInCode } from '../../src/engine/rename.ts'
import { idFrom, toolDefinition } from '../../src/engine/tools.ts'
import { lineOf, loadHandler } from '../../src/sandbox/compile.ts'
import { messageSchema } from '../../src/sandbox/messages.ts'
import { exampleProject } from '../../src/scenarios/blank/example.ts'
import { scenarioOf } from '../../src/scenarios/index.ts'

const host = () => ({
  clock: new VirtualClock(),
  nextTurn: () => new Promise<void>((resolve) => setImmediate(resolve)),
  load: loadHandler,
  lineOf,
})

const nodeOf = (project: Project, id: string) => project.nodes.find((node) => node.id === id)!
const run = (project: Project) => runLogic(buildJob(project, scenarioOf(project)), host())

/** The example, with its tool changed. */
function example(changes: Partial<Project['nodes'][number]> = {}, aws = {}) {
  const project = exampleProject()
  Object.assign(nodeOf(project, 'tool'), changes)
  nodeOf(project, 'tool').params.aws = aws
  return project
}

describe('an id made from a name', () => {
  it('is small letters, numbers and hyphens, starting with a letter', () => {
    expect(idFrom('PDF generator')).toBe('pdf-generator')
    expect(idFrom('  Send e-mail! ')).toBe('send-e-mail')
    expect(idFrom('2nd Café lookup')).toBe('nd-cafe-lookup')
    expect(idFrom('पीडीएफ')).toBe('')
    expect(idFrom('a'.repeat(60))).toHaveLength(40)
  })
})

describe('naming a tool', () => {
  it('shows the name, and moves the id and the code with it', () => {
    const { project, id } = setName(exampleProject(), 'tool', 'PDF generator')

    expect(id).toBe('pdf-generator')
    expect(displayName(nodeOf(project, id))).toBe('PDF generator')
    expect(project.edges).toContainEqual({ from: 'agent', to: 'pdf-generator' })
    expect(project.edges).toContainEqual({ from: 'pdf-generator', to: 'db' })
    expect(nodeOf(project, 'agent').code).toContain("tools: ['pdf-generator']")
    expect(nodeOf(project, 'agent').python).toContain("'tools': ['pdf-generator']")
    // A message from a tool has the role "tool": that isn't the box.
    expect(nodeOf(project, 'agent').code).toContain("role: 'tool'")
    expect(parseProject(project)).toEqual({ ok: true, project })
  })

  it('keeps an id that follows the name in step with it', () => {
    const first = setName(exampleProject(), 'tool', 'PDF generator')
    const second = setName(first.project, first.id, 'Report maker')

    expect(second.id).toBe('report-maker')
    expect(nodeOf(second.project, 'agent').code).toContain("tools: ['report-maker']")
  })

  it('leaves an id the learner chose', () => {
    const own = changeId(exampleProject(), 'tool', 'orders')
    const named = setName(own, 'orders', 'Order lookup')

    expect(named.id).toBe('orders')
    expect(displayName(nodeOf(named.project, 'orders'))).toBe('Order lookup')
  })

  it('goes back to the usual name and id when the name is taken away', () => {
    const named = setName(exampleProject(), 'tool', 'PDF generator')
    const cleared = setName(named.project, named.id, '  ')

    expect(cleared.id).toBe('tool')
    expect(nodeOf(cleared.project, 'tool')).not.toHaveProperty('name')
    expect(displayName(nodeOf(cleared.project, 'tool'))).toBe('Tool')
  })

  it('numbers an id that is taken', () => {
    const named = setName(exampleProject(), 'tool', 'db')

    expect(named.id).toBe('db-2')
    expect(displayName(nodeOf(named.project, 'db-2'))).toBe('db')
  })

  it('does nothing when the name is the same', () => {
    const project = exampleProject()

    expect(setName(project, 'tool', '').project).toBe(project)
  })
})

describe('changing an id', () => {
  it('says why an id can’t be used', () => {
    const project = exampleProject()

    expect(idProblem(project, 'tool', 'pdf')).toBeNull()
    expect(idProblem(project, 'tool', 'tool')).toBeNull()
    expect(idProblem(project, 'tool', 'my tool')).toContain('starts with a letter')
    expect(idProblem(project, 'tool', 'DB')).toContain('already has the id')
    expect(changeId(project, 'tool', 'db')).toBe(project)
  })

  it('follows into the failures that were set up', () => {
    const project = exampleProject()
    project.failures = [{ kind: 'slow', target: 'tool', atS: 5, forS: 10, factor: 2 }]

    expect(changeId(project, 'tool', 'pdf').failures[0]!.target).toBe('pdf')
  })

  it('leaves the rest of a design alone', () => {
    const project = exampleProject()
    const changed = changeId(project, 'tool', 'pdf')

    expect(nodeOf(changed, 'gateway')).toBe(nodeOf(project, 'gateway'))
    expect(removeElements(changed, ['pdf'], []).nodes).toHaveLength(7)
  })
})

describe('rewriting an id in code', () => {
  const js = (code: string) => renameInCode(code, 'tool', 'pdf', 'javascript')
  const python = (code: string) => renameInCode(code, 'tool', 'pdf', 'python')

  it('changes where a box is called or offered', () => {
    expect(js(`await send('tool', {})`)).toBe(`await send('pdf', {})`)
    expect(js('send ( "tool" )')).toBe('send ( "pdf" )')
    expect(js('send(`tool`, x)')).toBe('send(`pdf`, x)')
    expect(js(`const tools = ['search', 'tool']`)).toBe(`const tools = ['search', 'pdf']`)
    expect(js(`if (reply.body.tool === 'tool') {}`)).toBe(`if (reply.body.tool === 'pdf') {}`)
    expect(js(`reply.body['tool'] != 'tool'`)).toBe(`reply.body['tool'] != 'pdf'`)
    expect(python(`await send('tool', {})`)).toBe(`await send('pdf', {})`)
    expect(python(`chat = {'tools': ["tool"]}`)).toBe(`chat = {'tools': ["pdf"]}`)
    expect(python(`if reply['body']['tool'] == 'tool':`)).toBe(`if reply['body']['tool'] == 'pdf':`)
    expect(python(`if reply['body'].get('tool') == 'tool':`)).toBe(
      `if reply['body'].get('tool') == 'pdf':`,
    )
  })

  it('leaves other words, comments and text alone', () => {
    const same = [
      `messages.push({ role: 'tool', content })`,
      `// send('tool', {})`,
      `/* tools: ['tool'] */`,
      `const note = "send('tool')"`,
      `resend('tool')`,
      `send(reply.body.tool, {})`,
      `send('tool2', {})`,
      `const quote = /['"]/; const tool = 1`,
    ]
    for (const code of same) expect(js(code)).toBe(code)
    expect(python(`# send('tool')\nx = """tools: ['tool']"""`)).toContain(`send('tool')`)
    expect(python(`{'role': 'tool'}`)).toBe(`{'role': 'tool'}`)
  })

  it('still finds a call after a regular expression or a quote in a comment', () => {
    expect(js(`x.split(/'/); // it's here\nsend('tool')`)).toBe(
      `x.split(/'/); // it's here\nsend('pdf')`,
    )
    expect(python(`# it's here\nsend('tool')`)).toBe(`# it's here\nsend('pdf')`)
  })
})

describe('picking a tool by its words', () => {
  const reader = { id: 'read-orders', description: 'Reads orders from the database' }
  const pdf = { id: 'pdf-generator', name: 'PDF generator', description: 'Makes a PDF file' }

  it('takes the matching tools in the order the question says them', () => {
    const picks = pickTools("Read this month's orders and make a PDF", [pdf, reader])

    expect(picks).toEqual([
      { id: 'read-orders', words: ['read', 'orders'] },
      { id: 'pdf-generator', words: ['make', 'pdf'] },
    ])
  })

  it('takes none when no word is shared, such as for a vague description', () => {
    expect(pickTools('Make a PDF', [{ id: 'tool', description: 'Does stuff' }])).toEqual([])
    expect(pickTools('What is the weather?', [reader, pdf])).toEqual([])
    // "Report" means a PDF to a person, but it isn't the same word.
    expect(pickTools('A report, please', [pdf])).toEqual([])
  })

  it('treats a word and its plural as the same', () => {
    const lookup = { id: 'lookup', description: 'Finds an address or a query' }

    expect(pickTools('addresses', [lookup])).toHaveLength(1)
    expect(pickTools('queries', [lookup])).toHaveLength(1)
  })

  it('skips words that say nothing, such as "the" and "tool"', () => {
    expect(pickTools('use the tool for this', [{ id: 'tool', description: 'For the x' }])).toEqual(
      [],
    )
  })
})

describe('the model with tools that are described', () => {
  const data: ScenarioData = { database: {}, storage: {}, recommendations: [] }
  const tools: NodeOptions['tools'] = {
    'read-orders': { description: 'Reads orders from the database' },
    'pdf-generator': { description: 'Makes a PDF file' },
  }
  const question = { role: 'user', content: 'Read the orders and make a PDF' }
  const result = { role: 'tool', content: 'done' }
  const chat = (messages: unknown[], options: NodeOptions, offered = Object.keys(tools!)) =>
    createBuiltIn('ai-model', data, options)({ op: 'chat', messages, tools: offered }, 0)
      .body as Record<string, unknown>

  it('asks for each one the question needs, once, then answers', () => {
    // How many it asks for comes from the words, not from the setting.
    const options = { tools, toolCalls: 1 }

    expect(chat([question], options)).toMatchObject({
      tool: 'read-orders',
      matched: ['read', 'orders'],
    })
    expect(chat([question, result], options)).toMatchObject({ tool: 'pdf-generator' })
    expect(chat([question, result, result], options)).toHaveProperty('answer')
  })

  it('answers without a tool, and says so, when no word matches', () => {
    const asked = [{ role: 'user', content: 'Hello there' }]

    expect(chat(asked, { tools })).toMatchObject({ matched: [] })
    expect(chat(asked, { tools })).toHaveProperty('answer')
  })

  it('looks only at what was done since the last question', () => {
    const again = [question, result, result, { role: 'user', content: 'Make a PDF' }]

    expect(chat(again, { tools })).toMatchObject({ tool: 'pdf-generator' })
  })

  it('still asks for none when the setting is 0', () => {
    expect(chat([question], { tools, toolCalls: 0 })).toHaveProperty('answer')
  })

  it('asks in turn, as before, when the tools offered have no description', () => {
    expect(chat([question], { tools }, ['search', 'other'])).toEqual({
      tool: 'search',
      input: question.content,
    })
  })
})

describe('what the model is told about a tool', () => {
  it('is its id, its description and what it is given', () => {
    const node = {
      id: 'pdf-generator',
      description: 'Makes a PDF file',
      inputs: [{ name: 'title', type: 'string' as const }],
    }

    expect(toolDefinition(node)).toEqual({
      name: 'pdf-generator',
      description: 'Makes a PDF file',
      parameters: {
        type: 'object',
        properties: { title: { type: 'string' } },
        required: ['title'],
      },
    })
  })

  it('reaches the model’s box with the design', () => {
    const design = (project: Project) => designOf(project, scenarioOf(project)).nodes
    const options = (project: Project) => design(project).find((node) => node.id === 'ai')!.options

    expect(options(exampleProject())).toEqual({ toolCalls: 1 })
    expect(options(example({ description: 'Looks up an order' }))).toEqual({
      toolCalls: 1,
      tools: { tool: { description: 'Looks up an order' } },
    })
  })

  it('is saved with the project, and refused when it is wrong', () => {
    const project = example({
      name: 'Order lookup',
      description: 'Looks up an order',
      inputs: [{ name: 'id', type: 'string' }],
    })

    expect(parseProject(JSON.parse(JSON.stringify(project)))).toEqual({ ok: true, project })
    expect(parseProject(example({ name: 'a'.repeat(61) })).ok).toBe(false)
    expect(parseProject(example({ inputs: [{ name: 'two words', type: 'string' }] })).ok).toBe(
      false,
    )
  })
})

describe('the example agent with a described tool', () => {
  const described = () => {
    const named = setName(exampleProject(), 'tool', 'Order lookup')
    nodeOf(named.project, named.id).description = 'Looks up an order'
    return named.project
  }

  it('calls it because the question says “order”, and says why', async () => {
    const project = described()
    const runs = await run(project)

    expect(judge(scenarioOf(project).tests[0]!, runs[0]!).passed).toBe(true)
    expect(describePath(runs[0]!.trace)).toContain('order-lookup')
    expect(describeChoices(runs[0]!.trace)).toEqual(['ai picked order-lookup (matched “order”).'])
    expect(messageSchema.parse({ type: 'done', runs })).toEqual({ type: 'done', runs })
  })

  it('leaves it alone when the question is about something else', async () => {
    const project = described()
    project.requests[0]!.body = '{ "question": "Hello there" }'
    const runs = await run(project)

    expect(describePath(runs[0]!.trace)).not.toContain('order-lookup')
    expect(describeChoices(runs[0]!.trace)).toEqual([
      'ai used no tool: no word of the question is in a tool’s name or description.',
    ])
  })

  it('says nothing about picking when nothing is described', async () => {
    const runs = await run(exampleProject())

    expect(describeChoices(runs[0]!.trace)).toEqual([])
  })

  it('works the same in Python code', () => {
    const named = setName(exampleProject(), 'tool', 'Order lookup')

    expect(nodeOf(named.project, 'agent').python).toContain("'tools': ['order-lookup']")
  })
})

describe('the time a tool’s work takes', () => {
  const loadOf = async (project: Project) => {
    const scenario = scenarioOf(project)
    const profiles = await runProfile(buildProfileJob(project, scenario), host())
    return runLoad(buildLoadInput(project, scenario, profiles))
  }

  it('is added to the function’s own time', () => {
    const project = example({}, { workMs: 2000 })
    const model = setupOf(project, nodeOf(project, 'tool')).model!
    const plain = setupOf(exampleProject(), nodeOf(exampleProject(), 'tool')).model!

    const own = (of: typeof model) => (of.kind === 'function' ? of.serviceMs : 0)
    expect(own(model) - own(plain)).toBe(2000)
  })

  it('shows in a test run', async () => {
    const [plain] = await run(exampleProject())
    const [slow] = await run(example({}, { workMs: 2000 }))

    expect(slow!.timeMs - plain!.timeMs).toBe(2000)
  })

  it('makes a load run slower and dearer', async () => {
    const plain = await loadOf(exampleProject())
    const slow = await loadOf(example({}, { workMs: 2000 }))

    expect(slow.summary.p50Ms!).toBeGreaterThan(plain.summary.p50Ms! + 1500)
    expect(slow.cost!.totalUsd).toBeGreaterThan(plain.cost!.totalUsd)
  })

  it('fails the tool when it is longer than its time limit', async () => {
    const result = await loadOf(example({}, { workMs: 20_000 }))

    expect(result.summary.types.ask!.meets).toBe(false)
  })
})
