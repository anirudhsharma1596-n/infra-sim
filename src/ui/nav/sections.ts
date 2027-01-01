// The sidebar's menus. A section with neither components nor screens says "Soon".
import type { ComponentType } from '../../catalog/types.ts'
import type { Route } from './route.ts'

export interface Section {
  title: string
  /** Boxes to put on the canvas. */
  components?: ComponentType[]
  screens?: { route: Route; label: string }[]
}

export const sections: Section[] = [
  {
    title: 'Cloud',
    components: [
      'api-gateway',
      'cdn',
      'load-balancer',
      'app-server',
      'cache',
      'object-storage',
      'virtual-network',
    ],
  },
  { title: 'Databases', components: ['database', 'postgres', 'mongodb', 'cassandra'] },
  { title: 'AI Infra', components: ['agent', 'ai-model', 'embedding-model', 'vector-db', 'tool'] },
  {
    title: 'System Design',
    screens: [
      { route: 'canvas', label: 'Streaming service' },
      { route: 'blank', label: 'Blank canvas' },
    ],
  },
  {
    title: 'Distributed Systems',
    screens: [{ route: 'consistent-hashing', label: 'Consistent hashing' }],
  },
  { title: 'DSA' },
]
