import { networkOf } from '../../catalog/setup.ts'
import type { Project, ProjectNode } from '../project.ts'
import type { LogicJob, Scenario } from './types.ts'

/** The learner's code, or the starting code if they haven't changed it. */
export const codeFor = (node: Pick<ProjectNode, 'type' | 'code'>, scenario: Scenario) =>
  node.code ?? scenario.starterCode[node.type] ?? ''

/** The design as the sandbox needs it: what is there, and the code to run. */
export function designOf(project: Project, scenario: Scenario): LogicJob['design'] {
  const network = networkOf(project)
  return {
    nodes: project.nodes.map((node) => ({
      id: node.id,
      type: node.type,
      code: codeFor(node, scenario),
    })),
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
    requests: scenario.tests.map(({ request, entry, down }) => ({ request, entry, down })),
    data: scenario.data,
  }
}
