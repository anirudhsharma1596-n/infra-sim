import type { Project } from '../engine/project.ts'
import { designOf } from '../engine/logic/job.ts'
import { scenarioOf } from '../scenarios/index.ts'

/** Everything a run of the code depends on. Moving components about doesn't change it. */
export const designSignature = (project: Project) =>
  JSON.stringify([
    project.seed,
    // The components, their code and connections, and what a private subnet changes.
    designOf(project, scenarioOf(project)),
    project.requests,
    project.records,
  ])

/** A load run depends on the traffic, the settings and the failures too. */
export const loadSignature = (project: Project) =>
  designSignature(project) +
  JSON.stringify([project.traffic, project.failures, project.nodes.map((node) => node.params)])
