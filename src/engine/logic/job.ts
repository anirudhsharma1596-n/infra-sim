import { valuesOf, type Values } from '../../catalog/settings.ts'
import { networkOf } from '../../catalog/setup.ts'
import { checkerCode, loopCode } from '../loop.ts'
import type { Project, ProjectNode } from '../project.ts'
import type { LogicJob, NodeOptions, Scenario } from './types.ts'

/** The learner's code, or the starting code if they haven't changed it. */
export function codeFor(
  node: Pick<ProjectNode, 'id' | 'type' | 'code' | 'python' | 'critic'>,
  scenario: Scenario,
  project: Pick<Project, 'nodes' | 'edges' | 'language'>,
): string {
  // An Agent Loop's code is written from its steps, never by hand.
  if (node.type === 'agent-loop') {
    return loopCode(project, node.id, project.language ?? 'javascript')
  }
  const python = project.language === 'python'
  const own = python ? node.python : node.code
  if (own !== undefined) return own
  // A tool or an agent that checks starts with code that says yes.
  if (node.critic && (node.type === 'tool' || node.type === 'agent')) {
    return checkerCode(project.language ?? 'javascript')
  }
  const { starterCode, consumerCode } = python ? scenario.python : scenario
  /** A server that is handed messages rather than users' requests. */
  const takesMessages =
    node.type === 'app-server' &&
    project.edges.some((edge) => {
      const from = edge.to === node.id && project.nodes.find((other) => other.id === edge.from)
      const given = ['queue', 'notifications', 'stream']
      return from && given.includes(from.type)
    })
  return (takesMessages && consumerCode) || (starterCode[node.type] ?? '')
}

/** How often a payment provider goes wrong, as shares. Nothing for never. */
function paymentOptions(node: ProjectNode): NodeOptions | undefined {
  const values = valuesOf('payment', node.params.aws)
  const shares = [
    ['failShare', values.errorPct],
    ['declineShare', values.declinePct],
    ['lostShare', values.lostPct],
  ].flatMap(([name, percent]) =>
    (percent as number) > 0 ? [[name as string, (percent as number) / 100]] : [],
  )
  return shares.length ? (Object.fromEntries(shares) as NodeOptions) : undefined
}

/** How a tool, an agent or an LLM is set to fail. Nothing when it isn't. */
function failingOptions(values: Values): NodeOptions {
  const { failsFirst, failPct } = values as { failsFirst: number; failPct: number }
  return { ...(failsFirst > 0 && { failsFirst }), ...(failPct > 0 && { failShare: failPct / 100 }) }
}

function optionsOf(node: ProjectNode): NodeOptions | undefined {
  const { type, approval } = node
  if (type === 'payment') return paymentOptions(node)
  if (type === 'algorithm')
    return valuesOf(type, node.params.aws).keeps ? { keeps: true } : undefined
  if (type === 'tool' || type === 'agent' || type === 'agent-loop') {
    const values = valuesOf(type, node.params.aws)
    const workMs = type === 'tool' ? (values.workMs as number) : 0
    return {
      ...(workMs > 0 && { workMs }),
      timeoutMs: (values.timeoutS as number) * 1000,
      ...(type !== 'agent-loop' && failingOptions(values)),
      ...(approval && { approval }),
    }
  }
  if (type !== 'ai-model' && type !== 'embedding-model' && type !== 'stream') return undefined
  const values = valuesOf(type, node.params.aws)
  if (type === 'stream') return { partitions: values.partitions as number }
  if (type === 'embedding-model') return { dimensions: Number(values.dimensions) }
  return {
    toolCalls: values.toolCalls as number,
    ...(node.critic && { rejects: values.rejects as number }),
    ...failingOptions(values),
  }
}

/**
 * What a model is told about what it can pick that has a name or a description:
 * tools, and agents used as tools.
 */
function knownTools({ nodes }: Project): NodeOptions['tools'] {
  const known = nodes.filter(
    (node) =>
      (node.type === 'tool' || node.type === 'agent' || node.type === 'agent-loop') &&
      (node.name || node.description),
  )
  if (known.length === 0) return undefined
  return Object.fromEntries(
    known.map(({ id, name, description }) => [
      id,
      { ...(name && { name }), ...(description && { description }) },
    ]),
  )
}

/** The design as the sandbox needs it: what is there, and the code to run. */
export function designOf(project: Project, scenario: Scenario): LogicJob['design'] {
  const network = networkOf(project)
  const tools = knownTools(project)
  return {
    nodes: project.nodes.map((node) => {
      const own = optionsOf(node)
      const options = node.type === 'ai-model' && tools ? { ...own, tools } : own
      return {
        id: node.id,
        type: node.type,
        code: codeFor(node, scenario, project),
        ...(options && { options }),
        ...(node.algorithm && { algorithm: node.algorithm }),
      }
    }),
    edges: project.edges,
    ...(network && { network: network.rules }),
  }
}

/** What a job says about the code's language. JavaScript goes without saying. */
export const languageField = ({ language }: Pick<Project, 'language'>) =>
  language === 'python' ? { language } : {}

export function buildJob(project: Project, scenario: Scenario): LogicJob {
  return {
    kind: 'tests',
    ...languageField(project),
    seed: project.seed,
    design: designOf(project, scenario),
    // Only plain data: the checks stay outside the sandbox.
    requests: scenario.tests.map((test) => {
      const { request, entry, down, to, restarted, together, before, apart, provider } = test
      return {
        request,
        entry,
        down,
        ...(to && { to }),
        ...(restarted && { restarted }),
        ...(together && { together }),
        ...(before && { before }),
        ...(apart && { apart }),
        ...(provider && { provider }),
      }
    }),
    data: scenario.data,
  }
}
