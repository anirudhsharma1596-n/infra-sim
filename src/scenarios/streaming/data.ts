// What the built-in components hold. All of it is made up.
import type { ScenarioData } from '../../engine/logic/types.ts'

export const catalog = [
  { id: 1, title: 'The Paper Lantern' },
  { id: 2, title: 'Midnight Orchard' },
  { id: 3, title: 'Salt and Signal' },
  { id: 4, title: 'A Quiet Orbit' },
  { id: 5, title: 'The Last Ferry' },
  { id: 6, title: 'Copper Hills' },
]

export const video = { name: 'video 7', format: 'mp4' }

export const recommendations = [catalog[3]!, catalog[5]!]

export const data: ScenarioData = {
  database: {
    catalog,
    popular: catalog.slice(0, 3),
    'history:alice': [catalog[1]],
  },
  storage: { '/video/7': video },
  recommendations,
}
