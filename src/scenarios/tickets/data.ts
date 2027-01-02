// What the stores hold before a run: three shows and how many tickets each has.
import type { ScenarioData } from '../../engine/logic/types.ts'

export const data: ScenarioData = {
  database: {
    'show:rock': { left: 100 },
    'show:jazz': { left: 1 },
    'show:comedy': { left: 5 },
  },
  storage: {},
  recommendations: null,
}
