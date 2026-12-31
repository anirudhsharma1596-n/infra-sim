import { z } from 'zod'
import { componentTypes } from '../catalog/types.ts'
import { connectionProblem } from './design.ts'

const paramsSchema = z.record(z.string(), z.unknown())

const nodeSchema = z.object({
  /** Readable, because user code calls components by id. */
  id: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/i),
  type: z.enum(componentTypes),
  x: z.number(),
  y: z.number(),
  /** Kept per provider, so switching back loses nothing. */
  params: z.object({ aws: paramsSchema, azure: paramsSchema }),
  /** Only present once the learner has changed the starting code. */
  code: z.string().max(100_000).optional(),
  /** The code came from a file and hasn't been approved to run. */
  unreviewed: z.boolean().optional(),
})

export const MAX_RPS = 1_000_000
/** Ten minutes. */
export const MAX_DURATION_S = 600
/** What monthly cost is worked out from, unless changed: a tenth of the default peak. */
export const DEFAULT_AVERAGE_RPS = 500

export const failureKinds = [
  'kill-server',
  'lose-zone',
  'slow-server',
  'slow',
  'empty-cache',
  'ai-down',
] as const

const failureSchema = z.object({
  kind: z.enum(failureKinds),
  /** A component's id, or for a zone its letter. */
  target: z.string().max(40),
  atS: z.number().int().min(0).max(MAX_DURATION_S),
  forS: z.number().int().min(1).max(MAX_DURATION_S),
  /** How many times slower, for the slow kinds. */
  factor: z.number().min(1).max(100).optional(),
})

const projectSchema = z.object({
  version: z.literal(1),
  scenarioId: z.string(),
  provider: z.enum(['aws', 'azure']),
  seed: z.number().int(),
  nodes: z.array(nodeSchema).max(200),
  edges: z.array(z.object({ from: z.string(), to: z.string() })).max(1000),
  traffic: z.object({
    // Bounded, so that an imported file can't set off an endless load run.
    rps: z.number().min(0).max(MAX_RPS),
    mix: z.record(z.string(), z.number().nonnegative()),
    durationS: z.number().int().min(1).max(MAX_DURATION_S),
    pattern: z.enum(['steady', 'ramp', 'spike']),
    /** For monthly cost. `rps` is the test's peak. */
    averageRps: z.number().min(0).max(MAX_RPS).default(DEFAULT_AVERAGE_RPS),
  }),
  /** What breaks during a load run. */
  failures: z.array(failureSchema).max(20).default([]),
})

export type Project = z.infer<typeof projectSchema>
export type ProjectNode = Project['nodes'][number]
export type ProjectEdge = Project['edges'][number]
export type Failure = Project['failures'][number]
export type FailureKind = Failure['kind']

export type ParseResult = { ok: true; project: Project } | { ok: false; reason: string }

const refuse = (reason: string): ParseResult => ({ ok: false, reason })

/** Checks data from outside the app: an imported file or an old save. */
export function parseProject(input: unknown): ParseResult {
  const parsed = projectSchema.safeParse(input)
  if (!parsed.success) {
    const where = parsed.error.issues[0]?.path.join('.')
    return refuse(`This isn't a System Sim project${where ? ` (problem at ${where})` : ''}.`)
  }
  const project = parsed.data

  const ids = new Set<string>()
  for (const node of project.nodes) {
    if (ids.has(node.id)) return refuse(`Two components share the id "${node.id}".`)
    ids.add(node.id)
  }
  if (project.nodes.filter((node) => node.type === 'users').length !== 1) {
    return refuse('A project needs exactly one Users component.')
  }

  if (project.nodes.filter((node) => node.type === 'virtual-network').length > 1) {
    return refuse('A project can have only one virtual network.')
  }

  // Add the connections one at a time, so each obeys the same rules as on the canvas.
  const checked: Project = { ...project, edges: [] }
  for (const { from, to } of project.edges) {
    const problem = connectionProblem(checked, from, to)
    if (problem) return refuse(problem)
    checked.edges.push({ from, to })
  }
  return { ok: true, project: checked }
}
