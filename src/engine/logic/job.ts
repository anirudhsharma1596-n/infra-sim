import { valuesOf } from '../../catalog/settings.ts'
import { networkOf } from '../../catalog/setup.ts'
import type { Project, ProjectNode } from '../project.ts'
import type { LogicJob, NodeOptions, Scenario } from './types.ts'

/** The learner's code, or the starting code if they haven't changed it. */
export function codeFor(
  node: Pick<ProjectNode, 'id' | 'type' | 'code'>,
  scenario: Scenario,
  project: Pick<Project, 'nodes' | 'edges'>,
): string {
  if (node.code !== undefined) return node.code
  const behindQueue =
    node.type === 'app-server' &&
    project.edges.some(
      (edge) =>
        edge.to === node.id &&
        project.nodes.find((other) => other.id === edge.from)?.type === 'queue',
    )
  return (behindQueue && scenario.consumerCode) || (scenario.starterCode[node.type] ?? '')
}

function optionsOf(node: ProjectNode): NodeOptions | undefined {
  if (node.type !== 'ai-model' && node.type !== 'embedding-model') return undefined
  const values = valuesOf(node.type, node.params.aws)
  return node.type === 'ai-model'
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
      }
    }),
    edges: project.edges,
    ...(network && { network: network.rules }),
  }
}

export function buildJob(project: Project, scenario: Scenario): LogicJob {
  return {
    kind: 'tests',
    seed: project.seed,
    design: designOf(project, scenario),
    // Only plain data: the checks stay outside the sandbox.
    requests: scenario.tests.map(({ request, entry, down, to }) => ({
      request,
      entry,
      down,
      ...(to && { to }),
    })),
    data: scenario.data,
  }
}
