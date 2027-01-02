// The challenges there are, one canvas each.
import type { Scenario } from '../engine/logic/types.ts'
import type { Project } from '../engine/project.ts'
import { blankScenario, createBlankProject } from './blank/index.ts'
import { chatbot } from './chatbot/index.ts'
import { clicks } from './clicks/index.ts'
import { shop } from './ecommerce/index.ts'
import { livechat } from './livechat/index.ts'
import { orders } from './orders/index.ts'
import { payments } from './payments/index.ts'
import { shortener } from './shortener/index.ts'
import { streaming } from './streaming/index.ts'
import { tickets } from './tickets/index.ts'

export const scenarioIds = [
  'streaming',
  'shortener',
  'shop',
  'orders',
  'tickets',
  'payments',
  'clicks',
  'livechat',
  'chatbot',
  'blank',
] as const
export type ScenarioId = (typeof scenarioIds)[number]

export const isScenarioId = (id: string): id is ScenarioId =>
  (scenarioIds as readonly string[]).includes(id)

const fixed = { streaming, shortener, shop, orders, tickets, payments, clicks, livechat, chatbot }

/** The blank canvas's challenge depends on what its project says. */
export const scenarioOf = (project: Project): Scenario =>
  project.scenarioId === 'blank'
    ? blankScenario(project)
    : (fixed[project.scenarioId as keyof typeof fixed] ?? streaming)

export const createProject = (id: ScenarioId): Project =>
  id === 'blank' ? createBlankProject() : fixed[id].createProject()
