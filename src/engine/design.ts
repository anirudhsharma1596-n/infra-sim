// Every change a learner can make to a design. Nothing here is mutated: each
// function returns a new project, or the same one when there is nothing to do.
import { components } from '../catalog/index.ts'
import type { ComponentType } from '../catalog/types.ts'
import type { DsaComponent } from '../dsa/engine/types.ts'
import type { Project, ProjectEdge, ProjectNode } from './project.ts'

/** Size of a component on the canvas. */
export const NODE_WIDTH = 200
export const NODE_HEIGHT = 72

export interface Point {
  x: number
  y: number
}

/** "Database", or "Database 2" for the second one. A DSA component goes by its own name. */
export function displayName(node: Pick<ProjectNode, 'id' | 'type' | 'algorithm'>): string {
  if (node.algorithm) return node.algorithm.name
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
  return { ...project, nodes: project.nodes.map((other) => (other === node ? changed : other)) }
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
  return { ...project, nodes: project.nodes.filter((node) => !gone.has(node.id)), edges: keptEdges }
}

export function moveNodes(project: Project, moves: readonly ({ id: string } & Point)[]): Project {
  let changed = false
  const nodes = project.nodes.map((node) => {
    const move = moves.find((candidate) => candidate.id === node.id)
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
export function freePosition(project: Project, preferred: Point): Point {
  const stepX = NODE_WIDTH + 48
  const stepY = NODE_HEIGHT + 32
  const isFree = (spot: Point) =>
    project.nodes.every(
      (node) => Math.abs(node.x - spot.x) >= NODE_WIDTH || Math.abs(node.y - spot.y) >= NODE_HEIGHT,
    )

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
