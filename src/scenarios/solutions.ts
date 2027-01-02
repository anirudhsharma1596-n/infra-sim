// One worked answer for each challenge with stars, for Show solution.
import type { Project } from '../engine/project.ts'
import { referenceProject as chatbot } from './chatbot/solution.ts'
import { referenceProject as clicks } from './clicks/solution.ts'
import { referenceProject as shop } from './ecommerce/solution.ts'
import { referenceProject as livechat } from './livechat/solution.ts'
import { referenceProject as orders } from './orders/solution.ts'
import { referenceProject as payments } from './payments/solution.ts'
import { referenceProject as shortener } from './shortener/solution.ts'
import { referenceProject as streaming } from './streaming/solution.ts'
import { referenceProject as tickets } from './tickets/solution.ts'

export const solutions: Record<string, () => Project> = {
  streaming,
  shortener,
  shop,
  orders,
  tickets,
  payments,
  clicks,
  livechat,
  chatbot,
}
