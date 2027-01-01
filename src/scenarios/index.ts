// The challenges there are, one canvas each.
import type { Scenario } from '../engine/logic/types.ts'
import type { Project } from '../engine/project.ts'
import { blankScenario, createBlankProject } from './blank/index.ts'
import { streaming } from './streaming/index.ts'

export const scenarioIds = ['streaming', 'blank'] as const
export type ScenarioId = (typeof scenarioIds)[number]

export const isScenarioId = (id: string): id is ScenarioId =>
  (scenarioIds as readonly string[]).includes(id)

/** The blank canvas's challenge depends on what its project says. */
export const scenarioOf = (project: Project): Scenario =>
  project.scenarioId === 'blank' ? blankScenario(project) : streaming

export const createProject = (id: ScenarioId): Project =>
  id === 'blank' ? createBlankProject() : streaming.createProject()
