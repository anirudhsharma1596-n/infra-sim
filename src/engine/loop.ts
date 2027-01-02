// The Agent Loop: the boxes inside it are its steps. Either their numbers give
// the order, with the same number running at the same time, or a model picks:
// numbered boxes run first, and the LLM without a number asks for the others.
// A box in a loop may be another loop, so one can supervise others. One box may
// be the check (the critic): it judges what came out, and until it says yes the
// loop runs again. This says where they all sit, and writes the code each loop
// runs from its boxes.
import { valuesOf } from '../catalog/settings.ts'
import type { ComponentType } from '../catalog/types.ts'
import type { Language, Project, ProjectNode } from './project.ts'
import { NODE_HEIGHT, NODE_WIDTH } from './size.ts'

export const MAX_STEP = 99
/** How many times a loop may try one step. */
export const MAX_TRIES = 5

/** Room around the steps. The left holds their numbers. */
export const LOOP = {
  left: 44,
  /** Room for an arrow that goes round a box. */
  right: 44,
  top: 56,
  bottom: 18,
  /** Between two steps. */
  gap: 30,
  /** Between two boxes of the same step, which sit closer to read as one. */
  sameGap: 20,
  /** Between boxes side by side, with room for the number of the right one. */
  beside: 44,
}

const stepTypes: readonly ComponentType[] = ['tool', 'ai-model', 'agent', 'agent-loop']

export const canBeStep = (type: ComponentType) => stepTypes.includes(type)

/** What does something a person may have to say yes to. */
export const canApprove = (type: ComponentType) =>
  type === 'tool' || type === 'agent' || type === 'agent-loop'

/** What can check an answer: a model, or code of your own. */
export const canJudge = (type: ComponentType) =>
  type === 'ai-model' || type === 'tool' || type === 'agent'

export interface Step {
  step: number
  members: ProjectNode[]
}

/** What is set about a step failing or needing a yes, in a few words each. */
export function rulesOf(node: ProjectNode): string[] {
  if (!canBeStep(node.type)) return []
  const { failsFirst, failPct } = valuesOf(node.type, node.params.aws)
  return [
    ...((failsFirst as number) > 0 || (failPct as number) > 0 ? ['set to fail'] : []),
    ...(node.tries ? [`${node.tries} tries`] : []),
    ...(node.goOn ? ['can be skipped'] : []),
    ...(node.approval ? ['asks a person'] : []),
  ]
}

/** As they sit on the canvas, for boxes that nothing else puts in order. */
const byPlace = (a: ProjectNode, b: ProjectNode) =>
  a.y - b.y || a.x - b.x || a.id.localeCompare(b.id)

/** The loops a box is inside, the nearest first. */
export function ancestorsOf(nodes: readonly ProjectNode[], id: string): string[] {
  const loops: string[] = []
  let next = nodes.find((node) => node.id === id)?.loop
  while (next && next !== id && !loops.includes(next)) {
    loops.push(next)
    next = nodes.find((node) => node.id === next)?.loop
  }
  return loops
}

/** Boxes with a number, in that order, those with the same one together. */
function numbered(members: ProjectNode[], numberOf: (node: ProjectNode) => number): Step[] {
  const sorted = [...members].sort((a, b) => numberOf(a) - numberOf(b) || byPlace(a, b))
  const steps: Step[] = []
  for (const node of sorted) {
    const step = numberOf(node)
    if (steps.at(-1)?.step !== step) steps.push({ step, members: [] })
    steps.at(-1)!.members.push(node)
  }
  return steps
}

const membersOf = (nodes: readonly ProjectNode[], loopId: string) =>
  nodes.filter((node) => node.loop === loopId)

/** The box of a loop that checks its answer, if one does. */
export const criticOf = (nodes: readonly ProjectNode[], loopId: string): ProjectNode | null =>
  membersOf(nodes, loopId)
    .filter((node) => node.critic && canJudge(node.type))
    .sort(byPlace)[0] ?? null

/** The boxes that do the work, which is all of them but the check. */
function workersOf(nodes: readonly ProjectNode[], loopId: string) {
  const critic = criticOf(nodes, loopId)
  return membersOf(nodes, loopId).filter((node) => node !== critic)
}

/** The boxes in a loop, in the order their numbers give. */
export const stepsOf = (nodes: readonly ProjectNode[], loopId: string): Step[] =>
  numbered(workersOf(nodes, loopId), (node) => node.step ?? 1)

/** Who picks the next step: the numbers, or a model. */
export const picksOf = (loop: Pick<ProjectNode, 'params'> | undefined) =>
  valuesOf('agent-loop', loop?.params.aws ?? {}).mode === 'dynamic'

export const maxTurnsOf = (loop: Pick<ProjectNode, 'params'> | undefined) =>
  valuesOf('agent-loop', loop?.params.aws ?? {}).maxTurns as number

export const maxRoundsOf = (loop: Pick<ProjectNode, 'params'> | undefined) =>
  valuesOf('agent-loop', loop?.params.aws ?? {}).maxRounds as number

export interface Plan {
  /** A model picks, rather than the numbers giving the whole order. */
  dynamic: boolean
  /** What runs every time, in order. */
  first: Step[]
  /** The LLMs that could do the picking. A loop needs exactly one. */
  deciders: ProjectNode[]
  /** What the model picks from. */
  picked: ProjectNode[]
  /** Those of them that answer the user themselves. */
  handoffs: ProjectNode[]
  /** What checks the answer, and sends the loop round again. */
  critic: ProjectNode | null
}

export function planOf(nodes: readonly ProjectNode[], loopId: string): Plan {
  const dynamic = picksOf(nodes.find((node) => node.id === loopId))
  const critic = criticOf(nodes, loopId)
  if (!dynamic) {
    const first = stepsOf(nodes, loopId)
    return { dynamic, first, deciders: [], picked: [], handoffs: [], critic }
  }
  const members = workersOf(nodes, loopId)
  const free = members.filter((node) => node.first === undefined).sort(byPlace)
  const picked = free.filter((node) => node.type !== 'ai-model')
  return {
    dynamic,
    first: numbered(
      members.filter((node) => node.first !== undefined),
      (node) => node.first!,
    ),
    deciders: free.filter((node) => node.type === 'ai-model'),
    picked,
    handoffs: picked.filter((node) => node.handoff && canHandOver(node.type)),
    critic,
  }
}

/** Only an agent can be handed the user: a tool just does a job. */
export const canHandOver = (type: ComponentType) => type === 'agent' || type === 'agent-loop'

/** Each box that a model hands the user to, and the loop that does. */
export function handoffsOf(nodes: readonly ProjectNode[]): Map<string, string> {
  return new Map(
    nodes
      .filter((node) => node.type === 'agent-loop')
      .flatMap((loop) => planOf(nodes, loop.id).handoffs.map((node) => [node.id, loop.id])),
  )
}

/** The boxes as they are stacked in the loop, and listed beside it. */
export function rowsOf(nodes: readonly ProjectNode[], loopId: string): ProjectNode[][] {
  const { first, deciders, picked, critic } = planOf(nodes, loopId)
  const rows = [...first.map((step) => step.members), deciders, picked, critic ? [critic] : []]
  return rows.filter((row) => row.length > 0)
}

/** A box's place in its loop, and how much of any spare room it moves by. */
interface Spot {
  x: number
  y: number
  across: number
  down: number
}

/**
 * A loop with its boxes packed together, which is as small as it can be. They are
 * stacked, but a row with a loop in it is laid side by side.
 */
function packed(nodes: readonly ProjectNode[], loopId: string) {
  const spots = new Map<string, Spot>()
  let y = LOOP.top
  let widest = NODE_WIDTH
  const rows = rowsOf(nodes, loopId)
  for (const [i, members] of rows.entries()) {
    if (i > 0) y += LOOP.gap
    // Spare height goes between the rows. A single row has it around its boxes.
    const between = rows.length > 1 ? i / (rows.length - 1) : null
    if (members.some((node) => node.type === 'agent-loop')) {
      let x = LOOP.left
      let tallest = 0
      for (const [j, node] of members.entries()) {
        const size =
          node.type === 'agent-loop'
            ? loopSize(nodes, node.id)
            : { width: NODE_WIDTH, height: NODE_HEIGHT }
        const across = (j + 1) / (members.length + 1)
        spots.set(node.id, { x, y, across, down: between ?? 0.5 })
        x += size.width + LOOP.beside
        tallest = Math.max(tallest, size.height)
      }
      widest = Math.max(widest, x - LOOP.beside - LOOP.left)
      y += tallest
      continue
    }
    for (const [j, node] of members.entries()) {
      if (j > 0) y += LOOP.sameGap
      const down = between ?? (j + 1) / (members.length + 1)
      spots.set(node.id, { x: LOOP.left, y, across: 0.5, down })
      y += NODE_HEIGHT
    }
  }
  // An empty loop keeps room for one, to drop it into.
  if (spots.size === 0) y += NODE_HEIGHT
  return { spots, width: LOOP.left + widest + LOOP.right, height: y + LOOP.bottom }
}

/** As small as a loop can be dragged. */
export function neededSize(
  nodes: readonly ProjectNode[],
  loopId: string,
): { width: number; height: number } {
  const { width, height } = packed(nodes, loopId)
  return { width, height }
}

/**
 * Where each box of a loop sits, from the loop's corner, and how big the loop is.
 * One that was dragged bigger has its boxes spread out to fill it.
 */
function layout(nodes: readonly ProjectNode[], loopId: string) {
  const need = packed(nodes, loopId)
  const loop = nodes.find((node) => node.id === loopId)
  const width = Math.max(need.width, loop?.width ?? 0)
  const height = Math.max(need.height, loop?.height ?? 0)
  const offsets = new Map(
    [...need.spots].map(([id, spot]) => [
      id,
      {
        x: spot.x + Math.round((width - need.width) * spot.across),
        y: spot.y + Math.round((height - need.height) * spot.down),
      },
    ]),
  )
  return { offsets, width, height }
}

export function loopSize(
  nodes: readonly ProjectNode[],
  loopId: string,
): { width: number; height: number } {
  const { width, height } = layout(nodes, loopId)
  return { width, height }
}

/** Puts every box that is in a loop into its place there, from the outermost in. */
export function tidyLoops(project: Project): Project {
  const places = new Map<string, { x: number; y: number }>()
  const place = (loop: Pick<ProjectNode, 'id' | 'x' | 'y'>) => {
    for (const [id, offset] of layout(project.nodes, loop.id).offsets) {
      const spot = { x: loop.x + offset.x, y: loop.y + offset.y }
      places.set(id, spot)
      if (project.nodes.find((node) => node.id === id)!.type === 'agent-loop') {
        place({ id, ...spot })
      }
    }
  }
  for (const node of project.nodes) if (node.type === 'agent-loop' && !node.loop) place(node)

  let changed = false
  const nodes = project.nodes.map((node) => {
    const spot = places.get(node.id)
    if (!spot || (spot.x === node.x && spot.y === node.y)) return node
    changed = true
    return { ...node, ...spot }
  })
  return changed ? { ...project, nodes } : project
}

const heading = 'The Agent Loop writes this from its boxes and settings. Change those, not this.'
const passing = 'Step 1 is given the request. Each later step is given what the one before returned.'
const empty = 'This Agent Loop has no boxes in it yet'
const onlyCheck = 'This Agent Loop has only its check: put in what it should check'
const noVerdict = 'A check answers { pass: true } or { pass: false, because }'
const rounds = (count: number) => (count === 1 ? '1 round' : `${count} rounds`)

/** Why a loop whose model picks can't run as it is, or null if it can. */
export function decidingProblem({ dynamic, deciders }: Plan): string | null {
  if (!dynamic) return null
  if (deciders.length === 0) {
    return 'This Agent Loop needs an LLM without a number, to do the picking'
  }
  if (deciders.length > 1) {
    return 'Only one LLM can pick: give the others a number, or take them out'
  }
  return null
}

/** Why a loop has nothing to do, or null if it has. */
export function emptyProblem(nodes: readonly ProjectNode[], loopId: string): string | null {
  const members = membersOf(nodes, loopId)
  if (members.length === 0) return empty
  return workersOf(nodes, loopId).length === 0 ? onlyCheck : null
}

const indent = (lines: string[], by: string) => lines.map((line) => by + line).join('\n')
const together = (steps: Step[]) => steps.some(({ members }) => members.length > 1)
const quoted = (nodes: ProjectNode[]) => nodes.map((node) => `'${node.id}'`).join(', ')
const turns = (count: number) => (count === 1 ? '1 turn' : `${count} turns`)

/** Where a loop is checked, a model is also told what was wrong last time. */
const told = `...(req.feedback ? [{ role: 'system', content: req.feedback }] : []),`

/** The message one box is sent, as lines of JavaScript. */
function javascriptMessage({ id, type }: ProjectNode, first: boolean, again: boolean): string[] {
  if (type !== 'ai-model') return [`send('${id}', data)`]
  return [
    `send('${id}', {`,
    `  op: 'chat',`,
    `  messages: [`,
    ...(first ? [] : [`    { role: 'system', content: data },`]),
    ...(again ? [`    ${told}`] : []),
    `    { role: 'user', content: req.question ?? req },`,
    `  ],`,
    `})`,
  ]
}

/** A message that is sent again while it fails, if its box has more than one try. */
function javascriptTried(node: ProjectNode, lines: string[]): string[] {
  if (!node.tries) return lines
  const [head = '', ...rest] = lines
  const all = [`tried(${node.tries}, () => ${head}`, ...rest]
  all[all.length - 1] += ')'
  return all
}

const asked = (members: ProjectNode[]) => {
  const guarded = members.filter((node) => node.approval)
  if (guarded.length === 0) return ''
  const names = guarded.map((node) => node.id).join(' and ')
  return `A person must say yes before ${names} runs. The user is told to wait at once.`
}

/** The steps that run in order, as blocks of JavaScript. */
function javascriptSteps(steps: Step[], again: boolean): string[] {
  return steps.map(({ step, members }, i) => {
    const message = (node: ProjectNode) =>
      javascriptTried(node, javascriptMessage(node, i === 0, again))
    const note = asked(members)
    const person = note ? [`  // ${note}`] : []
    if (members.length === 1) {
      const node = members[0]!
      const [head = '', ...rest] = message(node)
      return [
        `  // Step ${step}`,
        ...person,
        indent([`reply = await ${head}`, ...rest], '  '),
        node.goOn
          ? `  if (reply.status >= 300) reply = without('${node.id}', reply)`
          : `  if (reply.status >= 300) return failed('${node.id}', reply)`,
        `  data = reply.body`,
      ].join('\n')
    }
    return [
      `  // Step ${step}: these run at the same time`,
      ...person,
      `  replies = await Promise.all([`,
      ...members.map((node) => {
        const lines = message(node)
        lines[lines.length - 1] += ','
        return indent(lines, '    ')
      }),
      `  ])`,
      ...members.map((node, j) => {
        const then = node.goOn
          ? `replies[${j}] = without('${node.id}', replies[${j}])`
          : `return failed('${node.id}', replies[${j}])`
        return `  if (replies[${j}].status >= 300) ${then}`
      }),
      `  data = replies.map((one) => one.body)`,
    ].join('\n')
  })
}

const handing = 'Handed over: what these answer is the answer, and the model isn’t asked again.'
const trying = 'Tried again while they fail, this many times in all.'
const doingWithout = 'Failing doesn’t stop the loop for these: the model is told, and carries on.'
const guarding = 'A person must say yes to these. Their no goes back to the model.'
const checking = ({ id }: ProjectNode) =>
  `${id} checks the result. Until it passes it, the whole loop runs again, told why.`

/** The part where the model picks, again and again. */
function javascriptPicking(plan: Plan, max: number) {
  const { deciders, picked, handoffs, first, critic } = plan
  const model = deciders[0]!
  const after = first.length > 0
  const over = handoffs.length > 0
  const system = after ? `\n    { role: 'system', content: data },` : ''
  // A checked answer is kept to be judged, rather than sent straight back.
  const answered = critic
    ? `answer = reply.body.answer\n    if (answer) break`
    : `if (reply.body.answer) return { status: 200, body: { answer: reply.body.answer } }`
  const gaveUp = `return { status: 500, body: { failed: '${model.id}', because: 'No answer after ${turns(max)}' } }`

  const retried = picked.filter((node) => node.tries)
  const optional = picked.filter((node) => node.goOn)
  const guarded = picked.filter((node) => node.approval)
  const tries = retried.map((node) => `'${node.id}': ${node.tries}`).join(', ')
  const rules = [
    ...(retried.length ? [`  // ${trying}`, `  const tries = { ${tries} }`] : []),
    ...(optional.length
      ? [`  // ${doingWithout}`, `  const optional = [${quoted(optional)}]`]
      : []),
    ...(guarded.length ? [`  // ${guarding}`] : []),
  ]
  const ask = model.tries
    ? `tried(${model.tries}, () => send('${model.id}', { op: 'chat', messages, tools }))`
    : `send('${model.id}', { op: 'chat', messages, tools })`
  const call = retried.length
    ? 'tried(tries[reply.body.tool] ?? 1, () => send(reply.body.tool, req))'
    : 'send(reply.body.tool, req)'
  const stops = [
    ...(guarded.length ? ['result.status !== 403'] : []),
    ...(optional.length ? ['!optional.includes(reply.body.tool)'] : []),
  ].join(' && ')
  const onFailure = stops
    ? `    if (result.status >= 300) {
      if (${stops}) return failed(reply.body.tool, result)
      messages.push({ role: 'tool', content: { failed: reply.body.tool, because: result.body } })
      continue
    }`
    : '    if (result.status >= 300) return failed(reply.body.tool, result)'

  return `  // The model picks a box, sees what came back, and picks again.
  const messages = [${system}${critic ? `\n    ${told}` : ''}
    { role: 'user', content: req.question ?? req },
  ]
  const tools = [${quoted(picked)}]${over ? `\n  // ${handing}\n  const handoffs = [${quoted(handoffs)}]` : ''}
${rules.length ? rules.join('\n') + '\n' : ''}${critic ? '  let answer\n' : ''}
  for (let turn = 1; turn <= ${max}; turn++) {
    reply = await ${ask}
    if (reply.status >= 300) return failed('${model.id}', reply)
    ${answered}

    // A box the model picks is given the request.
    const result = await ${call}
${onFailure}${over ? `\n    if (handoffs.includes(reply.body.tool)) return result` : ''}
    messages.push({ role: 'tool', content: result.body })
  }

  ${critic ? `if (!answer) ${gaveUp}` : gaveUp}`
}

/** Asks the check about what came out, and says what to do about its answer. */
function javascriptCheck({ id, tries }: ProjectNode, answer: string) {
  const sent = javascriptTried({ tries } as ProjectNode, [
    `send('${id}', {`,
    `    op: 'judge',`,
    `    question: req.question ?? req,`,
    `    answer: ${answer},`,
    `    round,`,
    `  })`,
  ])
  return `  // The check
  check = await ${sent.join('\n')}
  if (check.status >= 300) return failed('${id}', check)
  if (typeof check.body?.pass !== 'boolean') {
    return { status: 500, body: { failed: '${id}', because: '${noVerdict}' } }
  }
  if (check.body.pass) return { status: 200, body: ${answer} }
  req = { ...req, feedback: check.body.because }`
}

/** Whether the code needs to try again, or to stand in for a failed step. */
function helpersFor({ first, deciders, picked, critic }: Plan) {
  const ordered = first.flatMap((step) => step.members)
  const all = [...ordered, ...deciders, ...picked, ...(critic ? [critic] : [])]
  return {
    retries: all.some((node) => node.tries),
    // The model's own way of doing without is to be told.
    carriesOn: ordered.some((node) => node.goOn),
  }
}

/** Lines moved further in, leaving the empty ones empty. */
const deeper = (text: string, by: string) =>
  text.split('\n').map((line) => (line ? by + line : line)).join('\n')

function javascript(plan: Plan, max: number, tries: number): string {
  const { dynamic, first, critic } = plan
  const names = [
    ...(dynamic || first.some(({ members }) => members.length === 1) ? ['reply'] : []),
    ...(together(first) ? ['replies'] : []),
    ...(critic ? ['check'] : []),
  ]
  const steps = javascriptSteps(first, !!critic)
  const end = dynamic ? [javascriptPicking(plan, max)] : []
  const note = first.length > 0 ? `  // ${passing}\n` : ''
  const data = first.length > 0 ? '  let data = req\n' : ''

  let body: string
  if (!critic) {
    const done = dynamic ? [] : ['  return { status: 200, body: data }']
    body = `${note}${data}  let ${names.join(', ')}\n\n${[...steps, ...end, ...done].join('\n\n')}`
  } else {
    const round = [...steps, ...end, javascriptCheck(critic, dynamic ? '{ answer }' : 'data')]
    body = `${note}  // ${checking(critic)}
  let ${names.join(', ')}

  for (let round = 1; round <= ${tries}; round++) {
${data ? deeper(data, '  ') + '\n' : ''}${deeper(round.join('\n\n'), '  ')}
  }

  return { status: 500, body: { failed: '${critic.id}', because: 'Not passed after ${rounds(tries)}' } }`
  }
  const { retries, carriesOn } = helpersFor(plan)
  return `// ${heading}
async function handle(req, send) {
${body}
}

// A step that fails stops the loop, and says which one it was.
function failed(step, reply) {
  return { status: reply.status, body: { failed: step, because: reply.body } }
}
${
  retries
    ? `
// Tries a step again while it keeps failing, up to so many times in all.
async function tried(times, step) {
  let reply = await step()
  for (let go = 1; go < times && (reply.status >= 500 || reply.status === 429); go++) {
    reply = await step()
  }
  return reply
}
`
    : ''
}${
    carriesOn
      ? `
// What stands in for the result of a step that the loop can do without.
function without(step, reply) {
  return { status: 200, body: { failed: step, because: reply.body } }
}
`
      : ''
  }`
}

/**
 * MicroPython can't unpack a list into another, so what the check said is joined
 * on between what came before and the question.
 */
function pythonMessage({ id, type }: ProjectNode, first: boolean, again: boolean): string[] {
  if (type !== 'ai-model') return [`send('${id}', data)`]
  const system = `    {'role': 'system', 'content': data},`
  const question = `    {'role': 'user', 'content': question(req)},`
  const messages = !again
    ? [`'messages': [`, ...(first ? [] : [system]), question, `]})`]
    : first
      ? [`'messages': told(req) + [`, question, `]})`]
      : [`'messages': [`, system, `] + told(req) + [`, question, `]})`]
  const [opening, ...rest] = messages
  return [`send('${id}', {'op': 'chat', ${opening}`, ...rest]
}

/** A message that is sent again while it fails, if its box has more than one try. */
function pythonTried(node: ProjectNode, lines: string[]): string[] {
  if (!node.tries) return lines
  const [head = '', ...rest] = lines
  const all = [`tried(${node.tries}, lambda: ${head}`, ...rest]
  all[all.length - 1] += ')'
  return all
}

function pythonSteps(steps: Step[], again: boolean): string[] {
  return steps.map(({ step, members }, i) => {
    const message = (node: ProjectNode) => pythonTried(node, pythonMessage(node, i === 0, again))
    const note = asked(members)
    const person = note ? [`    # ${note}`] : []
    if (members.length === 1) {
      const node = members[0]!
      const [head = '', ...rest] = message(node)
      return [
        `    # Step ${step}`,
        ...person,
        indent([`reply = await ${head}`, ...rest], '    '),
        `    if reply['status'] >= 300:`,
        node.goOn
          ? `        reply = without('${node.id}', reply)`
          : `        return failed('${node.id}', reply)`,
        `    data = reply['body']`,
      ].join('\n')
    }
    return [
      `    # Step ${step}: these run at the same time`,
      ...person,
      `    replies = await asyncio.gather(`,
      ...members.map((node) => {
        const lines = message(node)
        lines[lines.length - 1] += ','
        return indent(lines, '        ')
      }),
      `    )`,
      // The list it hands back may be changed, to stand in for a failed one.
      ...(members.some((node) => node.goOn) ? ['    replies = list(replies)'] : []),
      ...members.flatMap((node, j) => [
        `    if replies[${j}]['status'] >= 300:`,
        node.goOn
          ? `        replies[${j}] = without('${node.id}', replies[${j}])`
          : `        return failed('${node.id}', replies[${j}])`,
      ]),
      `    data = [one['body'] for one in replies]`,
    ].join('\n')
  })
}

function pythonPicking({ deciders, picked, handoffs, first, critic }: Plan, max: number) {
  const model = deciders[0]!
  const after = first.length > 0
  const over = handoffs.length > 0
  const system = after ? `\n        {'role': 'system', 'content': data},` : ''
  const question = `\n        {'role': 'user', 'content': question(req)},\n    ]`
  const messages = !critic
    ? `[${system}${question}`
    : after
      ? `[${system}\n    ] + told(req) + [${question}`
      : `told(req) + [${question}`
  const answered = critic
    ? `answer = reply['body'].get('answer')
        if answer:
            break`
    : `if reply['body'].get('answer'):
            return {'status': 200, 'body': {'answer': reply['body']['answer']}}`
  const gaveUp = (by: string) => `${by}because = 'No answer after ${turns(max)}'
${by}return {'status': 500, 'body': {'failed': '${model.id}', 'because': because}}`

  const retried = picked.filter((node) => node.tries)
  const optional = picked.filter((node) => node.goOn)
  const guarded = picked.filter((node) => node.approval)
  const tries = retried.map((node) => `'${node.id}': ${node.tries}`).join(', ')
  const rules = [
    ...(retried.length ? [`    # ${trying}`, `    tries = {${tries}}`] : []),
    ...(optional.length ? [`    # ${doingWithout}`, `    optional = [${quoted(optional)}]`] : []),
    ...(guarded.length ? [`    # ${guarding}`] : []),
  ]
  const asking = `send('${model.id}', {'op': 'chat', 'messages': messages, 'tools': tools})`
  const ask = model.tries ? `tried(${model.tries}, lambda: ${asking})` : asking
  const call = retried.length
    ? 'tried(tries.get(name, 1), lambda: send(name, req))'
    : 'send(name, req)'
  const stops = [
    ...(guarded.length ? ["result['status'] != 403"] : []),
    ...(optional.length ? ['name not in optional'] : []),
  ].join(' and ')
  const onFailure = stops
    ? `        if result['status'] >= 300:
            if ${stops}:
                return failed(name, result)
            failure = {'failed': name, 'because': result['body']}
            messages.append({'role': 'tool', 'content': failure})
            continue`
    : `        if result['status'] >= 300:
            return failed(name, result)`

  return `    # The model picks a box, sees what came back, and picks again.
    messages = ${messages}
    tools = [${quoted(picked)}]${over ? `\n    # ${handing}\n    handoffs = [${quoted(handoffs)}]` : ''}
${rules.length ? rules.join('\n') + '\n' : ''}${critic ? '    answer = None\n' : ''}
    for turn in range(${max}):
        reply = await ${ask}
        if reply['status'] >= 300:
            return failed('${model.id}', reply)
        ${answered}

        # A box the model picks is given the request.
        name = reply['body']['tool']
        result = await ${call}
${onFailure}${over ? `\n        if name in handoffs:\n            return result` : ''}
        messages.append({'role': 'tool', 'content': result['body']})

${critic ? `    if not answer:\n${gaveUp('        ')}` : gaveUp('    ')}`
}

function pythonCheck({ id, tries }: ProjectNode, answer: string) {
  const sent = pythonTried({ tries } as ProjectNode, [
    `send('${id}', {`,
    `        'op': 'judge',`,
    `        'question': question(req),`,
    `        'answer': ${answer},`,
    `        'round': attempt,`,
    `    })`,
  ])
  return `    # The check
    check = await ${sent.join('\n')}
    if check['status'] >= 300:
        return failed('${id}', check)
    verdict = check['body']
    if not isinstance(verdict, dict) or not isinstance(verdict.get('pass'), bool):
        because = '${noVerdict}'
        return {'status': 500, 'body': {'failed': '${id}', 'because': because}}
    if verdict['pass']:
        return {'status': 200, 'body': ${answer}}
    req = dict(req) if isinstance(req, dict) else {'question': req}
    req['feedback'] = verdict.get('because')`
}

function python(plan: Plan, max: number, tries: number): string {
  const { dynamic, first, critic } = plan
  const asks = dynamic || first.some((step) => step.members.some((n) => n.type === 'ai-model'))
  const steps = pythonSteps(first, !!critic)
  const end = dynamic ? [pythonPicking(plan, max)] : []
  const note = first.length > 0 ? `    # ${passing}\n` : ''
  const data = first.length > 0 ? '    data = req\n' : ''

  let body: string
  if (!critic) {
    const done = dynamic ? [] : [`    return {'status': 200, 'body': data}`]
    body = `${note}${data && data + '\n'}${[...steps, ...end, ...done].join('\n\n')}`
  } else {
    const checked = pythonCheck(critic, dynamic ? "{'answer': answer}" : 'data')
    const round = [...steps, ...end, checked].join('\n\n')
    body = `${note}    # ${checking(critic)}
    for attempt in range(1, ${tries + 1}):
${data && deeper(data, '    ') + '\n'}${deeper(round, '    ')}

    because = 'Not passed after ${rounds(tries)}'
    return {'status': 500, 'body': {'failed': '${critic.id}', 'because': because}}`
  }
  const question =
    asks || critic
      ? `

def question(req):
    return req.get('question', req) if isinstance(req, dict) else req
`
      : ''
  const feedback =
    critic && (dynamic || asks)
      ? `

def told(req):
    # What the check found wrong last time, for a model.
    feedback = req.get('feedback') if isinstance(req, dict) else None
    return [{'role': 'system', 'content': feedback}] if feedback else []
`
      : ''
  const { retries, carriesOn } = helpersFor(plan)
  const tried = retries
    ? `

# Tries a step again while it keeps failing, up to so many times in all.
async def tried(times, step):
    reply = await step()
    for go in range(1, times):
        if reply['status'] < 500 and reply['status'] != 429:
            break
        reply = await step()
    return reply
`
    : ''
  const without = carriesOn
    ? `

# What stands in for the result of a step that the loop can do without.
def without(step, reply):
    return {'status': 200, 'body': {'failed': step, 'because': reply['body']}}
`
    : ''
  return `# ${heading}
${together(first) ? 'import asyncio\n\n\n' : ''}async def handle(req, send, memory):
${body}


# A step that fails stops the loop, and says which one it was.
def failed(step, reply):
    return {'status': reply['status'], 'body': {'failed': step, 'because': reply['body']}}
${tried}${without}${question}${feedback}`
}

/** A loop that can't run says why, to whoever calls it. */
function stuck(reason: string, language: Language): string {
  return language === 'python'
    ? `# ${heading}
async def handle(req, send, memory):
    return {'status': 500, 'body': '${reason}'}
`
    : `// ${heading}
async function handle() {
  return { status: 500, body: '${reason}' }
}
`
}

/** The code a loop runs. Ids are letters, digits and hyphens, so none needs escaping. */
export function loopCode(
  project: Pick<Project, 'nodes'>,
  loopId: string,
  language: Language,
): string {
  const plan = planOf(project.nodes, loopId)
  const reason = emptyProblem(project.nodes, loopId) ?? decidingProblem(plan)
  if (reason) return stuck(reason, language)
  const loop = project.nodes.find((node) => node.id === loopId)
  const write = language === 'python' ? python : javascript
  return write(plan, maxTurnsOf(loop), maxRoundsOf(loop))
}

/** What a tool or an agent starts with when it is made the check. */
export function checkerCode(language: Language): string {
  return language === 'python'
    ? `async def handle(req, send, memory):
    # Checks an answer. req['answer'] is what came out, and req['round'] the try.
    # Say {'pass': True}, or {'pass': False, 'because': ...} to have it done again.
    return {'status': 200, 'body': {'pass': True}}
`
    : `async function handle(req) {
  // Checks an answer. req.answer is what came out, and req.round the try.
  // Say { pass: true }, or { pass: false, because } to have it done again.
  return { status: 200, body: { pass: true } }
}
`
}
