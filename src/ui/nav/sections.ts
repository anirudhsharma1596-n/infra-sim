// The sidebar's menus. A section with neither components nor screens says "Soon".
import type { ComponentType } from '../../catalog/types.ts'
import type { Route } from './route.ts'

/** Which colour a box's icon has. Users is in no menu. */
export type Group = 'users' | 'cloud' | 'databases' | 'ai'

export interface Section {
  title: string
  /** Boxes to put on the canvas. */
  components?: ComponentType[]
  /** The colour of those boxes' icons. */
  group?: Group
  screens?: { route: Route; label: string }[]
  /** A small heading over the screens, where a menu has boxes too. */
  screensTitle?: string
  /** Canvases with something wrong to put right, above the other screens. */
  problems?: { route: Route; label: string }[]
}

export const sections: Section[] = [
  {
    title: 'Cloud',
    group: 'cloud',
    components: [
      'api-gateway',
      'cdn',
      'load-balancer',
      'app-server',
      'cache',
      'object-storage',
      'queue',
      'payment',
      'virtual-network',
    ],
  },
  {
    title: 'Databases',
    group: 'databases',
    components: ['database', 'postgres', 'mongodb', 'cassandra'],
  },
  {
    title: 'AI Infra',
    group: 'ai',
    components: ['agent', 'ai-model', 'embedding-model', 'vector-db', 'tool'],
    problems: [{ route: 'chatbot', label: 'Chatbot forgets' }],
    screensTitle: 'Training lessons',
    screens: [
      { route: 'sft', label: 'SFT' },
      { route: 'dpo', label: 'DPO' },
      { route: 'rlhf', label: 'RLHF' },
    ],
  },
  {
    title: 'System Design',
    screens: [
      { route: 'canvas', label: 'Streaming service' },
      { route: 'shortener', label: 'URL shortener' },
      { route: 'shop', label: 'Online shop' },
      { route: 'blank', label: 'Blank canvas' },
    ],
  },
  {
    title: 'Distributed Systems',
    screens: [
      { route: 'consistent-hashing', label: 'Consistent hashing' },
      { route: 'cache-eviction', label: 'Cache eviction' },
      { route: 'rate-limiter', label: 'Rate limiter' },
      { route: 'load-balancing', label: 'Load balancing' },
    ],
  },
  {
    title: 'DSA',
    screens: [
      { route: 'bloom-filter', label: 'Bloom filter' },
      { route: 'autocomplete', label: 'Autocomplete' },
      { route: 'top-k', label: 'Top K' },
    ],
  },
]

export const groupOf = (type: ComponentType): Group =>
  sections.find((section) => section.components?.includes(type))?.group ?? 'users'
