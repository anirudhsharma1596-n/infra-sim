import { valuesOf } from '../../catalog/settings.ts'
import { networkOf } from '../../catalog/setup.ts'
import type { Project, ProjectNode } from '../project.ts'
import type { LogicJob, NodeOptions, Scenario } from './types.ts'

/** The learner's code, or the starting code if they haven't changed it. */
export function codeFor(
  node: Pick<ProjectNode, 'id' | 'type' | 'code' | 'python'>,
  scenario: Scenario,
  project: Pick<Project, 'nodes' | 'edges' | 'language'>,
): string {
  const python = project.language === 'python'
  const own = python ? node.python : node.code
  if (own !== undefined) return own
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

function optionsOf(node: ProjectNode): NodeOptions | undefined {
  const { type } = node
  if (type === 'payment') return paymentOptions(node)
  if (type === 'algorithm')
    return valuesOf(type, node.params.aws).keeps ? { keeps: true } : undefined
  if (type !== 'ai-model' && type !== 'embedding-model' && type !== 'stream') return undefined
  const values = valuesOf(type, node.params.aws)
  if (type === 'stream') return { partitions: values.partitions as number }
  return type === 'ai-model'
    ? { toolCalls: values.toolCalls as number }
    : { dimensions: Number(values.dimensions) }
}

/** The design as the sandbox needs it: what is there, and the code to run. */
export function designOf(project: Project, scenario: Scenario): LogicJob['design'] {
  const network = networkOf(project)
  return {
    nodes: project.nodes.map((node) => {
      const options = optionsOf(node)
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
