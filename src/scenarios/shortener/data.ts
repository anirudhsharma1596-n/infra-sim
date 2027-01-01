// What the shortener's database starts with. All of it is made up.
import type { ScenarioData } from '../../engine/logic/types.ts'

export const links = {
  'link:docs': 'https://example.com/help/getting-started/your-first-design',
  'link:news': 'https://example.com/blog/2027/01/what-is-new-this-month',
}

export const data: ScenarioData = { database: links, storage: {}, recommendations: [] }
