// Every change a learner can make to a design. Nothing here is mutated: each
// function returns a new project, or the same one when there is nothing to do.
import { components } from '../catalog/index.ts'
import type { ComponentType } from '../catalog/types.ts'
import type { DsaComponent } from '../dsa/engine/types.ts'
import {
  ancestorsOf,
  canBeStep,
  canApprove,
  canHandOver,
  canJudge,
  criticOf,
  LOOP,
  loopSize,
  MAX_STEP,
  MAX_TRIES,
  neededSize,
  picksOf,
  stepsOf,
  tidyLoops,
} from './loop.ts'
import { MAX_LOOP_SIZE, type Project, type ProjectEdge, type ProjectNode } from './project.ts'
import { renameInCode } from './rename.ts'
import { NODE_HEIGHT, NODE_WIDTH } from './size.ts'
import { idFrom, MAX_NAME, NODE_ID, type ToolInput } from './tools.ts'

export { NODE_HEIGHT, NODE_WIDTH }

export interface Point {
  x: number
  y: number
}

/**
 * "Database", or "Database 2" for the second one. A DSA component, and a tool
 * that has been named, go by their own names.
 */
export function displayName(node: Pick<ProjectNode, 'id' | 'type' | 'algorithm' | 'name'>): string {
  if (node.algorithm) return node.algorithm.name
  if (node.name) return node.name
  const { label, idPrefix } = components[node.type]
  const number = node.id.startsWith(idPrefix) ? node.id.slice(idPrefix.length) : ''
  return number ? `${label} ${number}` : label
}

function nextId(project: Project, type: ComponentType): string {
  const prefix = components[type].idPrefix
  const taken = new Set(project.nodes.map((node) => node.id))
  if (!taken.has(prefix)) return prefix
  let number = 2
  while (taken.has(`${prefix}${number}`)) number += 1
  return `${prefix}${number}`
}

export function addNode(
  project: Project,
  type: ComponentType,
  at: Point,
  /** Settings it starts with, such as a rate limiter's type. */
  params: Record<string, unknown> = {},
  /** What a DSA component runs. */
  algorithm?: DsaComponent,
): { project: Project; id: string } {
  // There is only one virtual network.
  const existing = type === 'virtual-network' && project.nodes.find((node) => node.type === type)
  if (existing) return { project, id: existing.id }

  const id = nextId(project, type)
  const node: ProjectNode = {
    id,
    type,
    x: at.x,
    y: at.y,
    params: { aws: params, azure: {} },
    ...(algorithm && { algorithm }),
  }
  return { project: { ...project, nodes: [...project.nodes, node] }, id }
}

/** Puts another copy of an algorithm in a DSA component's box. */
export function setAlgorithm(project: Project, id: string, algorithm: DsaComponent): Project {
  const node = project.nodes.find((other) => other.id === id)
  if (!node?.algorithm) return project
  const changed: ProjectNode = { ...node, algorithm }
  // It is the learner's own, saved here.
  delete changed.unreviewed
  return { ...project, nodes: project.nodes.map((other) => (other === node ? changed : other)) }
}

/** Changes one setting. Settings are kept per provider; only AWS has them so far. */
export function setParam(project: Project, id: string, key: string, value: unknown): Project {
  const node = project.nodes.find((other) => other.id === id)
  if (!node || node.params.aws[key] === value) return project
  const changed = { ...node, params: { ...node.params, aws: { ...node.params.aws, [key]: value } } }
  const next = { ...project, nodes: project.nodes.map((other) => (other === node ? changed : other)) }
  // Who picks changes how a loop's boxes are stacked.
  return node.type === 'agent-loop' && key === 'mode' ? makeRoom(tidyLoops(next), id) : next
}

/** Whether a box that a model picks answers the user itself, instead of reporting back. */
export function setHandoff(project: Project, id: string, on: boolean): Project {
  const node = project.nodes.find((other) => other.id === id)
  if (!node || !canHandOver(node.type) || !!node.handoff === on) return project
  const changed: ProjectNode = { ...node, handoff: true }
  if (!on) delete changed.handoff
  return { ...project, nodes: project.nodes.map((other) => (other === node ? changed : other)) }
}

/**
 * Gives a component another id, everywhere it is named: arrows, failures,
 * requests and the code that calls it.
 */
export function renameNode(project: Project, from: string, to: string): Project {
  if (from === to || !project.nodes.some((node) => node.id === from)) return project
  const other = (id: string) => (id === from ? to : id)
  const nodes = project.nodes.map((node) => {
    const code = node.code && renameInCode(node.code, from, to, 'javascript')
    const python = node.python && renameInCode(node.python, from, to, 'python')
    const same = code === node.code && python === node.python && node.loop !== from
    if (node.id !== from && same) return node
    return {
      ...node,
      id: other(node.id),
      // A loop's boxes are in it by its id.
      ...(node.loop !== undefined && { loop: other(node.loop) }),
      ...(code !== undefined && { code }),
      ...(python !== undefined && { python }),
    }
  })
  return {
    ...project,
    nodes,
    edges: project.edges.map((edge) => ({ from: other(edge.from), to: other(edge.to) })),
    failures: project.failures.map((failure) =>
      failure.kind !== 'lose-zone' && failure.target === from
        ? { ...failure, target: to }
        : failure,
    ),
    requests: project.requests.map((request) =>
      request.to === from ? { ...request, to } : request,
    ),
  }
}

/** Why a component can't have this id, in plain words, or null if it can. */
export function idProblem(project: Project, id: string, wanted: string): string | null {
  if (!NODE_ID.test(wanted)) {
    return 'An id starts with a letter, then has only letters, numbers and hyphens, up to 40.'
  }
  const taken = project.nodes.some(
    (node) => node.id !== id && node.id.toLowerCase() === wanted.toLowerCase(),
  )
  return taken ? `Another box already has the id ${wanted}.` : null
}

export function changeId(project: Project, id: string, wanted: string): Project {
  return idProblem(project, id, wanted) ? project : renameNode(project, id, wanted)
}

/** `base`, or `base-2` and so on if another component has it. */
function freeId(project: Project, id: string, base: string): string {
  let wanted = base
  for (let number = 2; idProblem(project, id, wanted); number += 1) {
    wanted = `${base.slice(0, 36)}-${number}`
  }
  return wanted
}

/** Whether the id was made for it, from its type or its name, and never chosen. */
function followsName({ id, type, name }: ProjectNode): boolean {
  const { idPrefix } = components[type]
  if (id.startsWith(idPrefix) && /^\d*$/.test(id.slice(idPrefix.length))) return true
  const made = idFrom(name ?? '')
  return !!made && (id === made || (id.startsWith(`${made}-`) && /-\d+$/.test(id)))
}

/**
 * Names a component. The id goes with the name, so code reads the same way,
 * until the learner gives it an id of their own.
 */
export function setName(
  project: Project,
  id: string,
  typed: string,
): { project: Project; id: string } {
  const node = project.nodes.find((other) => other.id === id)
  const name = typed.trim().slice(0, MAX_NAME)
  if (!node || name === (node.name ?? '')) return { project, id }

  const made = idFrom(name)
  const prefix = components[node.type].idPrefix
  // With no name, or one no id can be made from, it goes by its type again.
  const usual = () =>
    nextId({ ...project, nodes: project.nodes.filter((n) => n !== node) }, node.type)
  const wanted = !followsName(node)
    ? id
    : made
      ? freeId(project, id, made)
      : id.startsWith(prefix)
        ? id
        : usual()

  const named: ProjectNode = { ...node, name }
  if (!name) delete named.name
  const nodes = project.nodes.map((other) => (other === node ? named : other))
  return { project: renameNode({ ...project, nodes }, id, wanted), id: wanted }
}

/** What the model is told about a tool. Typed, like code, so not an undo step. */
export function setToolDetails(
  project: Project,
  id: string,
  { description, inputs }: { description?: string; inputs?: ToolInput[] },
): Project {
  const nodes = project.nodes.map((node) => {
    if (node.id !== id) return node
    const changed = {
      ...node,
      ...(description !== undefined && { description }),
      ...(inputs !== undefined && { inputs }),
    }
    if (!changed.description) delete changed.description
    if (!changed.inputs?.length) delete changed.inputs
    return changed
  })
  return { ...project, nodes }
}

/** Code sending to users through a WebSocket goes back the way requests came in. */
const sendsBack = (source: ComponentType, target: ComponentType) =>
  target === 'websocket' && components[source].runtime === 'user-code'

/**
 * Whether an arrow is a server sending to users. Nothing follows from it, so it
 * makes no loop with the arrow that brought the request.
 */
export function isPush({ nodes }: Pick<Project, 'nodes'>, { from, to }: ProjectEdge): boolean {
  const source = nodes.find((node) => node.id === from)
  const target = nodes.find((node) => node.id === to)
  return !!source && !!target && sendsBack(source.type, target.type)
}

/** Is there a path of connections from one component to another? */
function reaches(project: Project, from: string, to: string): boolean {
  const seen = new Set<string>()
  const queue = [from]
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    if (id === to) return true
    if (seen.has(id)) continue
    seen.add(id)
    for (const edge of project.edges) {
      if (edge.from === id && !isPush(project, edge)) queue.push(edge.to)
    }
  }
  return false
}

/** Why `from` may not call `to`, in plain words, or null if it may. */
export function connectionProblem(project: Project, from: string, to: string): string | null {
  const source = project.nodes.find((node) => node.id === from)
  const target = project.nodes.find((node) => node.id === to)
  if (!source || !target) return 'A connection points at a component that does not exist.'
  if (from === to) return "A component can't call itself."
  if (source.type === 'virtual-network' || target.type === 'virtual-network') {
    return 'The virtual network has no connections: it surrounds the components that live in it.'
  }
  if (target.type === 'users') return 'Nothing calls Users: requests start there.'

  const sourceName = displayName(source)
  const targetName = displayName(target)
  // The only arrows from a loop are to its own steps, and they aren't drawn.
  if (source.type === 'agent-loop' && target.loop !== from) {
    return canBeStep(target.type)
      ? `Drag ${targetName} into ${sourceName} instead: its steps need no arrows.`
      : `${sourceName} only runs the boxes inside it: a Tool, an LLM, an Agent or a loop.`
  }
  const { calls } = components[source.type]
  const runsCode = components[source.type].runtime === 'user-code'
  if (target.type === 'algorithm' && !runsCode && (calls === 'any' || calls.length > 0)) {
    return `Only code can call ${targetName}. Draw the arrow from an app server.`
  }
  if (calls !== 'any' && calls.length === 0) {
    return `${sourceName} only answers requests. It doesn't call other components.`
  }
  if (calls !== 'any' && !calls.includes(target.type)) {
    const allowed =
      source.type === 'users'
        ? 'the CDN, the API gateway, a load balancer, a rate limiter or a WebSocket'
        : source.type === 'notifications'
          ? 'a Queue or an App server'
          : source.type === 'websocket'
            ? 'a load balancer or an App server'
            : 'an App server'
    return `${sourceName} can only call ${allowed}, not ${targetName}.`
  }
  if (project.edges.some((edge) => edge.from === from && edge.to === to)) {
    return `${sourceName} already calls ${targetName}.`
  }
  const group = project.edges.find((edge) => edge.from === from)
  if (source.type === 'load-balancer' && group) {
    const server = project.nodes.find((node) => node.id === group.to)!
    return `${sourceName} already has its group of servers. Raise the instance count of ${displayName(server)} instead.`
  }
  if (source.type === 'rate-limiter' && group) {
    const behind = project.nodes.find((node) => node.id === group.to)!
    return `${sourceName} already protects ${displayName(behind)}. Use another rate limiter for something else.`
  }
  if (source.type === 'circuit-breaker' && group) {
    const behind = project.nodes.find((node) => node.id === group.to)!
    return `${sourceName} already protects ${displayName(behind)}. Use another circuit breaker for something else.`
  }
  if (source.type === 'websocket' && group) {
    const behind = project.nodes.find((node) => node.id === group.to)!
    return `${sourceName} already passes everything to ${displayName(behind)}.`
  }
  if (source.type === 'queue' && group) {
    const server = project.nodes.find((node) => node.id === group.to)!
    return `${sourceName} already has its consumer. Raise the instance count of ${displayName(server)} instead.`
  }
  if (!sendsBack(source.type, target.type) && reaches(project, to, from)) {
    return `That would make a loop: ${targetName} already leads to ${sourceName}.`
  }
  return null
}

export function connect(
  project: Project,
  from: string,
  to: string,
): { ok: true; project: Project } | { ok: false; reason: string } {
  const reason = connectionProblem(project, from, to)
  if (reason) return { ok: false, reason }
  return { ok: true, project: { ...project, edges: [...project.edges, { from, to }] } }
}

/** Removes components (never Users) and connections, including any left dangling. */
export function removeElements(
  project: Project,
  nodeIds: readonly string[],
  edges: readonly ProjectEdge[],
): Project {
  const gone = new Set(
    project.nodes
      .filter((node) => node.type !== 'users' && nodeIds.includes(node.id))
      .map((node) => node.id),
  )
  const keptEdges = project.edges.filter(
    (edge) =>
      !gone.has(edge.from) &&
      !gone.has(edge.to) &&
      !edges.some((other) => other.from === edge.from && other.to === edge.to),
  )
  if (gone.size === 0 && keptEdges.length === project.edges.length) return project
  /** A step stays one while its loop is there and still calls it. */
  const stays = (node: ProjectNode) =>
    !gone.has(node.id) && keptEdges.some((edge) => edge.from === node.loop && edge.to === node.id)
  const freed = project.nodes.filter((node) => node.loop && !gone.has(node.id) && !stays(node))
  const nodes = project.nodes
    .filter((node) => !gone.has(node.id))
    .map((node) => (freed.includes(node) ? outOfLoop(node) : node))
  let next: Project = { ...project, nodes, edges: keptEdges }
  const left = project.nodes.flatMap((node) => (node.loop && !stays(node) ? [node.loop] : []))
  for (const loop of new Set(left)) if (!gone.has(loop)) next = closeUp(next, loop)
  next = tidyLoops(next)
  // Out of its loop but still inside the one around that, a box would look like a step.
  for (const node of freed) {
    const outer = ancestorsOf(project.nodes, node.id).filter((id) => !gone.has(id))
    const around = outer.at(-1)
    if (around) next = moveBelow(next, node.id, around)
  }
  return next
}

function outOfLoop(node: ProjectNode): ProjectNode {
  const free = { ...node }
  delete free.loop
  delete free.step
  delete free.first
  delete free.critic
  delete free.tries
  delete free.goOn
  delete free.approval
  return free
}

/** Numbers a loop's steps 1, 2, 3 again, once one has gone. */
function closeUp(project: Project, loopId: string): Project {
  const members = project.nodes.filter((node) => node.loop === loopId)
  /** The place of each number among those in use. */
  const ranks = (numbers: (number | undefined)[]) =>
    [...new Set(numbers.filter((number) => number !== undefined))].sort((a, b) => a - b)
  const steps = ranks(members.map((node) => node.step))
  const firsts = ranks(members.map((node) => node.first))
  const nodes = project.nodes.map((node) => {
    if (node.loop !== loopId) return node
    const step = steps.indexOf(node.step!) + 1
    const first = firsts.indexOf(node.first!) + 1
    if ((step || undefined) === node.step && (first || undefined) === node.first) return node
    return { ...node, ...(step && { step }), ...(first && { first }) }
  })
  return { ...project, nodes }
}

const NOT_A_STEP =
  'Only a Tool, an LLM, an Agent or another Agent Loop can be a step of an Agent Loop.'

/** Why a box can't be a step of a loop, in plain words, or null if it can. */
export function joinProblem(project: Project, id: string, loopId: string): string | null {
  const node = project.nodes.find((other) => other.id === id)
  const loop = project.nodes.find((other) => other.id === loopId)
  if (!node || loop?.type !== 'agent-loop') return 'There is no such loop.'
  if (!canBeStep(node.type)) return NOT_A_STEP
  if (id === loopId) return 'A loop can’t be inside itself.'
  const names = [displayName(node), displayName(loop)]
  if (ancestorsOf(project.nodes, loopId).includes(id)) {
    return `${names[1]} is inside ${names[0]}, so ${names[0]} can’t go inside it.`
  }
  if (node.loop !== loopId && reaches(project, id, loopId)) {
    const calls = project.edges.some((edge) => edge.from === id && edge.to === loopId)
    const how = calls ? 'calls' : 'leads to'
    return `${names[0]} already ${how} ${names[1]}, so it can’t be one of its steps too.`
  }
  return null
}

/** The loop that holds all the others around this one, or this one itself. */
const outermost = (project: Project, id: string) => ancestorsOf(project.nodes, id).at(-1) ?? id

/** Moves boxes out of the way of a loop, which grows downwards as it fills. */
function makeRoom(project: Project, loopId: string): Project {
  const loop = project.nodes.find((node) => node.id === outermost(project, loopId))!
  const { width, height } = loopSize(project.nodes, loop.id)
  const covered = project.nodes
    .filter((node) => !node.loop && node.type !== 'agent-loop')
    .filter(
      (node) =>
        node.x < loop.x + width &&
        node.x + NODE_WIDTH > loop.x &&
        node.y < loop.y + height &&
        node.y + NODE_HEIGHT > loop.y,
    )
    .sort((a, b) => a.y - b.y)
  let next = project
  for (const node of covered) {
    const others = { ...next, nodes: next.nodes.filter((other) => other.id !== node.id) }
    const below = freePosition(others, { x: node.x, y: loop.y + height + 24 })
    next = moveNodes(next, [{ id: node.id, ...below }])
  }
  return next
}

/** Moves what is beyond a loop's right and bottom edges as far as they moved. */
function slide(before: Project, after: Project, loopId: string): Project {
  const loop = before.nodes.find((node) => node.id === loopId)!
  const [was, is] = [loopSize(before.nodes, loopId), loopSize(after.nodes, loopId)]
  const moves = after.nodes
    .filter((node) => !node.loop && node.id !== loopId)
    .map((node) => ({
      id: node.id,
      x: node.x >= loop.x + was.width ? node.x + is.width - was.width : node.x,
      y: node.y >= loop.y + was.height ? node.y + is.height - was.height : node.y,
    }))
  return moveNodes(after, moves)
}

/**
 * Makes a loop the size it was dragged to, though never smaller than its boxes
 * need. Null goes back to fitting them. What is beyond it moves with its edges.
 */
export function resizeLoop(
  project: Project,
  id: string,
  size: { width: number; height: number } | null,
): Project {
  const node = project.nodes.find((other) => other.id === id)
  if (node?.type !== 'agent-loop') return project
  const need = neededSize(project.nodes, id)
  const changed: ProjectNode = { ...node }
  for (const side of ['width', 'height'] as const) {
    const chosen = size && Math.min(MAX_LOOP_SIZE, Math.round(size[side]))
    if (chosen && chosen > need[side]) changed[side] = chosen
    else delete changed[side]
  }
  if (changed.width === node.width && changed.height === node.height) return project
  const nodes = project.nodes.map((other) => (other === node ? changed : other))
  return slide(project, tidyLoops({ ...project, nodes }), outermost(project, id))
}

/** Puts a box, with whatever is in it, under a loop where it can't be taken for a step. */
function moveBelow(project: Project, id: string, loopId: string): Project {
  const loop = project.nodes.find((node) => node.id === loopId)!
  const node = project.nodes.find((other) => other.id === id)!
  const others = {
    ...project,
    nodes: project.nodes.filter(
      (other) => other !== node && !ancestorsOf(project.nodes, other.id).includes(id),
    ),
  }
  const below = loop.y + loopSize(project.nodes, loopId).height + 24
  const spot = freePosition(others, { x: loop.x + LOOP.left, y: below }, node.type)
  return moveNodes(project, [{ id, ...spot }])
}

/** Makes a box the last step of a loop. */
export function joinLoop(
  project: Project,
  id: string,
  loopId: string,
): { ok: true; project: Project } | { ok: false; reason: string } {
  const reason = joinProblem(project, id, loopId)
  if (reason) return { ok: false, reason }
  if (project.nodes.find((node) => node.id === id)!.loop === loopId) return { ok: true, project }
  const free = leaveLoop(project, id)
  const last = stepsOf(free.nodes, loopId).at(-1)?.step ?? 0
  const step = Math.min(last + 1, MAX_STEP)
  const nodes = free.nodes.map((node) => (node.id === id ? { ...node, loop: loopId, step } : node))
  const next = { ...free, nodes, edges: [...free.edges, { from: loopId, to: id }] }
  return { ok: true, project: makeRoom(tidyLoops(next), loopId) }
}

/** Takes a box out of its loop. It stays where it is. */
export function leaveLoop(project: Project, id: string): Project {
  const loopId = project.nodes.find((node) => node.id === id)?.loop
  if (!loopId) return project
  const nodes = project.nodes.map((node) => (node.id === id ? outOfLoop(node) : node))
  const edges = project.edges.filter((edge) => edge.from !== loopId || edge.to !== id)
  return tidyLoops(closeUp({ ...project, nodes, edges }, loopId))
}

/** Takes a box out of its loop and puts it below, where it can't be taken for a step. */
export function takeOut(project: Project, id: string): Project {
  const loopId = project.nodes.find((node) => node.id === id)?.loop
  if (!loopId) return project
  const around = outermost(project, loopId)
  return moveBelow(leaveLoop(project, id), id, around)
}

/**
 * Makes one box of a loop its check, or none. The box that was the check before
 * becomes the last step again.
 */
export function setCritic(project: Project, loopId: string, id: string | null): Project {
  const chosen = project.nodes.find((node) => node.id === id)
  if (id !== null && (chosen?.loop !== loopId || !canJudge(chosen.type))) return project
  const before = criticOf(project.nodes, loopId)
  if ((before?.id ?? null) === id) return project

  const nodes = project.nodes.map((node) => {
    if (node.id !== id) return node
    const checking: ProjectNode = { ...node, critic: true }
    delete checking.step
    delete checking.first
    // Nobody is asked before the check, and there is no carrying on without it.
    delete checking.goOn
    delete checking.approval
    return checking
  })
  let next = closeUp({ ...project, nodes }, loopId)
  if (before) {
    const others = next.nodes.filter((node) => node.id !== before.id)
    const last = stepsOf(others, loopId).at(-1)?.step ?? 0
    next = {
      ...next,
      nodes: next.nodes.map((node) => {
        if (node.id !== before.id) return node
        const step: ProjectNode = { ...node, step: Math.min(last + 1, MAX_STEP) }
        delete step.critic
        return step
      }),
    }
  }
  return makeRoom(tidyLoops(next), loopId)
}

/**
 * Changes a box's number. Boxes with the same number run at the same time. In a
 * loop whose model picks, it is the number of what runs first, and no number
 * leaves the box to the model.
 */
export function setStep(project: Project, id: string, typed: number | null): Project {
  const node = project.nodes.find((other) => other.id === id)
  // The check runs last, whatever the numbers say.
  if (!node?.loop || node.critic || (typed !== null && !Number.isFinite(typed))) return project
  const dynamic = picksOf(project.nodes.find((other) => other.id === node.loop))
  // The order the numbers give needs one for every box.
  if (typed === null && !dynamic) return project
  const number = typed === null ? null : Math.min(MAX_STEP, Math.max(1, Math.round(typed)))
  const field = dynamic ? 'first' : 'step'
  if ((number ?? undefined) === node[field]) return project
  const changed: ProjectNode = { ...node }
  if (number === null) delete changed[field]
  else changed[field] = number
  const nodes = project.nodes.map((other) => (other === node ? changed : other))
  return makeRoom(tidyLoops({ ...project, nodes }), node.loop)
}

/** What a loop does about one of its steps. Null takes a person out of it. */
export interface Rules {
  tries?: number
  goOn?: boolean
  approval?: 'yes' | 'no' | null
}

export function setRules(project: Project, id: string, rules: Rules): Project {
  const node = project.nodes.find((other) => other.id === id)
  if (!node?.loop) return project
  const changed: ProjectNode = { ...node }
  if (rules.tries !== undefined && Number.isFinite(rules.tries)) {
    const tries = Math.min(MAX_TRIES, Math.max(1, Math.round(rules.tries)))
    if (tries > 1) changed.tries = tries
    else delete changed.tries
  }
  // The check only has tries.
  if (rules.goOn !== undefined && !node.critic) {
    if (rules.goOn) changed.goOn = true
    else delete changed.goOn
  }
  // A person can be asked before something is done, not before a model is asked.
  if (rules.approval !== undefined && !node.critic && canApprove(node.type)) {
    if (rules.approval) changed.approval = rules.approval
    else delete changed.approval
  }
  const same = (['tries', 'goOn', 'approval'] as const).every((key) => changed[key] === node[key])
  if (same) return project
  return { ...project, nodes: project.nodes.map((other) => (other === node ? changed : other)) }
}

/**
 * The innermost loop that a box put here would be inside, going by the middle of
 * its heading. A loop that is being moved can't land in itself.
 */
export function loopAt(project: Project, { x, y }: Point, moving?: string): string | null {
  const dragged = project.nodes.find((node) => node.id === moving)
  const width =
    dragged?.type === 'agent-loop' ? loopSize(project.nodes, dragged.id).width : NODE_WIDTH
  const middle = { x: x + width / 2, y: y + NODE_HEIGHT / 2 }
  let found: string | null = null
  let depth = -1
  for (const loop of project.nodes) {
    if (loop.type !== 'agent-loop' || loop.id === moving) continue
    const around = ancestorsOf(project.nodes, loop.id)
    if (moving && around.includes(moving)) continue
    const size = loopSize(project.nodes, loop.id)
    const inside =
      middle.x >= loop.x &&
      middle.x <= loop.x + size.width &&
      middle.y >= loop.y &&
      middle.y <= loop.y + size.height
    if (inside && around.length >= depth) [found, depth] = [loop.id, around.length]
  }
  return found
}

/**
 * After boxes have been dragged from where they were in `before`: one now inside
 * a loop is a step of it, and one dragged out of its loop is let go.
 */
export function settleBoxes(
  project: Project,
  before: Project,
): { project: Project; notice: string | null } {
  const old = new Map(before.nodes.map((node) => [node.id, node]))
  const shifted = new Set(
    project.nodes.flatMap((node) => {
      const was = old.get(node.id)
      return was && (was.x !== node.x || was.y !== node.y) ? [node.id] : []
    }),
  )
  // What moved because the loop around it did has nothing new to settle.
  const moved = project.nodes.filter(
    (node) =>
      shifted.has(node.id) && !ancestorsOf(project.nodes, node.id).some((id) => shifted.has(id)),
  )
  const movedLoops = new Set(moved.flatMap((n) => (n.type === 'agent-loop' ? [n.id] : [])))
  // A loop put down over a box takes it in, as long as it can be a step.
  const covered = project.nodes.filter((node) => {
    if (node.loop || movedLoops.has(node.id) || !canBeStep(node.type)) return false
    const loop = loopAt(project, node, node.id)
    return loop !== null && movedLoops.has(loop) && !joinProblem(project, node.id, loop)
  })

  let next = project
  let notice: string | null = null
  for (const { id } of new Set([...moved, ...covered])) {
    const node = next.nodes.find((other) => other.id === id)!
    const loop = loopAt(next, node, id)
    if (loop === (node.loop ?? null)) continue
    if (!loop) {
      next = leaveLoop(next, id)
      continue
    }
    // A loop that only lies over another, and can't go in it, is left alone.
    if (node.type === 'agent-loop' && !node.loop && joinProblem(next, id, loop)) continue
    const joined = joinLoop(next, id, loop)
    if (joined.ok) next = joined.project
    else {
      // It can't stay inside, where it would look like a step.
      notice = joined.reason
      const { x, y } = old.get(id)!
      next = moveNodes(next, [{ id, x, y }])
    }
  }
  return { project: tidyLoops(next), notice }
}

export function moveNodes(project: Project, moves: readonly ({ id: string } & Point)[]): Project {
  const moveOf = (id: string) => moves.find((candidate) => candidate.id === id)
  const find = (id: string) => project.nodes.find((node) => node.id === id)!
  let changed = false
  const nodes = project.nodes.map((node) => {
    let move: Point | undefined = moveOf(node.id)
    // A loop takes all that is in it along.
    const loop = move ? undefined : ancestorsOf(project.nodes, node.id).find(moveOf)
    if (loop) {
      const [from, to] = [find(loop), moveOf(loop)!]
      move = { x: node.x + to.x - from.x, y: node.y + to.y - from.y }
    }
    if (!move || (move.x === node.x && move.y === node.y)) return node
    changed = true
    return { ...node, x: move.x, y: move.y }
  })
  return changed ? { ...project, nodes } : project
}

/**
 * The empty spot nearest to where we would like to put a component. Spots to the
 * left are a last resort, because a design reads from Users towards the right.
 */
export function freePosition(project: Project, preferred: Point, type?: ComponentType): Point {
  const stepX = NODE_WIDTH + 48
  const stepY = NODE_HEIGHT + 32
  /** An Agent Loop is bigger than the other boxes. */
  const sizeOf = (kind: ComponentType | undefined, id: string) =>
    kind === 'agent-loop'
      ? loopSize(project.nodes, id)
      : { width: NODE_WIDTH, height: NODE_HEIGHT }
  const added = sizeOf(type, '')
  const isFree = (spot: Point) =>
    project.nodes.every((node) => {
      const { width, height } = sizeOf(node.type, node.id)
      return (
        spot.x + added.width <= node.x ||
        node.x + width <= spot.x ||
        spot.y + added.height <= node.y ||
        node.y + height <= spot.y
      )
    })

  const offsets: Point[] = []
  for (let column = -3; column <= 3; column += 1) {
    for (let row = -6; row <= 6; row += 1) offsets.push({ x: column * stepX, y: row * stepY })
  }
  // The canvas is wider than it is tall, so going up or down counts for more.
  const distance = (o: Point) => Math.hypot(o.x, o.y * 1.5)
  offsets.sort((a, b) => Number(a.x < 0) - Number(b.x < 0) || distance(a) - distance(b))

  const offset = offsets.find((o) => isFree({ x: preferred.x + o.x, y: preferred.y + o.y }))
  return offset ? { x: preferred.x + offset.x, y: preferred.y + offset.y } : preferred
}
