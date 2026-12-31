import { networkOf } from '../catalog/setup.ts'
import { codeFor } from '../engine/logic/job.ts'
import type { Project } from '../engine/project.ts'
import { streaming } from '../scenarios/streaming/index.ts'

/** Everything a run of the code depends on. Moving components about doesn't change it. */
export const designSignature = (project: Project) =>
  JSON.stringify([
    project.seed,
    project.nodes.map((node) => [node.id, node.type, codeFor(node, streaming)]),
    project.edges,
    // A private subnet changes what the code can reach.
    networkOf(project)?.rules,
  ])

/** A load run depends on the traffic, the settings and the failures too. */
export const loadSignature = (project: Project) =>
  designSignature(project) +
  JSON.stringify([project.traffic, project.failures, project.nodes.map((node) => node.params)])
