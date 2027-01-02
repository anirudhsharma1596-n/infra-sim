import { z } from 'zod'
import { componentTypes } from '../catalog/types.ts'
import { componentSchema } from '../dsa/engine/schema.ts'
import { connectionProblem } from './design.ts'
import { canBeStep, MAX_STEP, MAX_TRIES } from './loop.ts'
import { INPUT_NAME, inputTypes, MAX_DESCRIPTION, MAX_INPUTS, MAX_NAME, NODE_ID } from './tools.ts'

const paramsSchema = z.record(z.string(), z.unknown())

/** What code can be written in. JavaScript when a project doesn't say. */
export const languages = ['javascript', 'python'] as const
export type Language = (typeof languages)[number]

/** As far as an Agent Loop can be dragged out. */
export const MAX_LOOP_SIZE = 20_000

const nodeSchema = z.object({
  /** Readable, because user code calls components by id. */
  id: z.string().regex(NODE_ID),
  type: z.enum(componentTypes),
  x: z.number(),
  y: z.number(),
  /** An Agent Loop that was dragged to more room than its boxes need. */
  width: z.number().int().positive().max(MAX_LOOP_SIZE).optional(),
  height: z.number().int().positive().max(MAX_LOOP_SIZE).optional(),
  /** Kept per provider, so switching back loses nothing. */
  params: z.object({ aws: paramsSchema, azure: paramsSchema }),
  /** Only present once the learner has changed the starting code. */
  code: z.string().max(100_000).optional(),
  /** The same in Python. Each language keeps its own. */
  python: z.string().max(100_000).optional(),
  /** The code came from a file and hasn't been approved to run. */
  unreviewed: z.boolean().optional(),
  /** A DSA component: a copy of what was saved on the DSA canvas. */
  algorithm: componentSchema.optional(),
  /** The Agent Loop this box is a step of. */
  loop: z.string().regex(NODE_ID).optional(),
  /** When it runs there. Steps with the same number run at the same time. */
  step: z.number().int().min(1).max(MAX_STEP).optional(),
  /** In a loop whose model picks: this box runs first, in this order. */
  first: z.number().int().min(1).max(MAX_STEP).optional(),
  /** An agent that, once picked, answers the user itself instead of reporting back. */
  handoff: z.boolean().optional(),
  /** The box of its loop that checks the answer, and sends the loop round again. */
  critic: z.boolean().optional(),
  /** How many times its loop tries it while it fails. Once when left out. */
  tries: z.number().int().min(1).max(MAX_TRIES).optional(),
  /** Its loop carries on without it when it still fails. */
  goOn: z.boolean().optional(),
  /** Its loop asks a person before running it, and this is what they answer. */
  approval: z.enum(['yes', 'no']).optional(),
  /** The learner's own name for a tool or an agent. */
  name: z.string().max(MAX_NAME).optional(),
  /** What a tool or an agent does, which the model reads when it chooses one. */
  description: z.string().max(MAX_DESCRIPTION).optional(),
  /** What a tool is given, as the model is told. */
  inputs: z
    .array(z.object({ name: z.string().regex(INPUT_NAME), type: z.enum(inputTypes) }))
    .max(MAX_INPUTS)
    .optional(),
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

/** What a request may be called. */
export const REQUEST_NAME = /^[a-z][a-z0-9-]{0,39}$/i

/** A kind of request the learner defines, on the blank canvas. */
const requestSchema = z.object({
  name: z.string().regex(REQUEST_NAME),
  path: z.string().max(200),
  /** What differs from one of these requests to the next, which decides what caching can do. */
  varies: z.enum(['nothing', 'users', 'items']),
  /** A JSON object sent with the request, as the learner typed it. */
  body: z.string().max(2000).default(''),
  /** The p99 latency to stay under. */
  p99Ms: z.number().int().min(1).max(600_000),
  /** The status a test run should get back. */
  expect: z.number().int().min(100).max(599),
  /** Which box Users sends it to, when they are connected to more than one. */
  to: z.string().max(40).optional(),
})

export const MAX_REQUESTS = 8

const projectSchema = z.object({
  version: z.literal(1),
  scenarioId: z.string(),
  provider: z.enum(['aws', 'azure']),
  /** Which of the two kinds of code runs. */
  language: z.enum(languages).optional(),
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
  /** Only the blank canvas uses these two. */
  requests: z.array(requestSchema).max(MAX_REQUESTS).default([]),
  /** What the databases start with, as a JSON object the learner typed. */
  records: z.string().max(20_000).default(''),
})

export type Project = z.infer<typeof projectSchema>
export type ProjectNode = Project['nodes'][number]
export type ProjectEdge = Project['edges'][number]
export type Failure = Project['failures'][number]
export type FailureKind = Failure['kind']
export type ProjectRequest = Project['requests'][number]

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
    if (node.type === 'algorithm' && !node.algorithm) {
      return refuse(`The DSA component "${node.id}" has no algorithm in it.`)
    }
  }
  if (project.nodes.filter((node) => node.type === 'users').length !== 1) {
    return refuse('A project needs exactly one Users component.')
  }

  if (new Set(project.requests.map((request) => request.name)).size < project.requests.length) {
    return refuse('Two requests share a name.')
  }

  if (project.nodes.filter((node) => node.type === 'virtual-network').length > 1) {
    return refuse('A project can have only one virtual network.')
  }

  const loops = new Set(project.nodes.flatMap((n) => (n.type === 'agent-loop' ? [n.id] : [])))
  for (const { id, type, loop } of project.nodes) {
    if (loop && !(loops.has(loop) && canBeStep(type))) {
      return refuse(`The component "${id}" is in a loop that can’t hold it.`)
    }
  }

  // Add the connections one at a time, so each obeys the same rules as on the canvas.
  const checked: Project = { ...project, edges: [] }
  // A loop calls its steps, whether or not the file has the arrows that say so.
  const missing = project.nodes.flatMap(({ id, loop }) =>
    loop && !project.edges.some((edge) => edge.from === loop && edge.to === id)
      ? [{ from: loop, to: id }]
      : [],
  )
  for (const { from, to } of [...project.edges, ...missing]) {
    const problem = connectionProblem(checked, from, to)
    if (problem) return refuse(problem)
    checked.edges.push({ from, to })
  }
  return { ok: true, project: checked }
}
