// One worked answer for each challenge with stars, for Show solution.
import type { Project } from '../engine/project.ts'
import { referenceProject as chatbot } from './chatbot/solution.ts'
import { referenceProject as shop } from './ecommerce/solution.ts'
import { referenceProject as shortener } from './shortener/solution.ts'
import { referenceProject as streaming } from './streaming/solution.ts'

export const solutions: Record<string, () => Project> = { streaming, shortener, shop, chatbot }
