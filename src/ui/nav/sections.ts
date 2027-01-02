// The menus of boxes beside the canvas, and what the Problems page lists.
import { limiterTypes } from '../../catalog/rateLimiter.ts'
import type { ComponentType } from '../../catalog/types.ts'
import type { Route } from './route.ts'

/** Which colour a box's icon has. Users is in no menu. */
export type Group = 'users' | 'cloud' | 'databases' | 'ai'

export interface Section {
  title: string
  /** The colour of these boxes' icons. */
  group: Group
  /** Boxes to put on the canvas. */
  components: ComponentType[]
}

export const sections: Section[] = [
  {
    title: 'Cloud',
    group: 'cloud',
    components: [
      'api-gateway',
      'websocket',
      'cdn',
      'load-balancer',
      'rate-limiter',
      'circuit-breaker',
      'app-server',
      'cache',
      'object-storage',
      'queue',
      'notifications',
      'stream',
      'payment',
      'email-sms',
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
    components: ['agent', 'agent-loop', 'ai-model', 'embedding-model', 'vector-db', 'tool'],
  },
  // One line for each canvas saved from the DSA screen. Their icon has the
  // colour a Code block has there.
  {
    title: 'DSA components',
    group: 'ai',
    components: ['algorithm'],
  },
]

/** Boxes that open into their types, and the setting each type is. */
export const typesOf: Partial<
  Record<
    ComponentType,
    { setting: string; types: readonly { value: string; label: string; help: string }[] }
  >
> = {
  'rate-limiter': { setting: 'algorithm', types: limiterTypes },
}

export interface Problem {
  route: Route
  label: string
  /** One line on the card. */
  about: string
}

export const catalogue: { title: string; problems: Problem[] }[] = [
  {
    title: 'System design',
    problems: [
      {
        route: 'streaming',
        label: 'Streaming service',
        about: 'Videos, a catalog and recommendations, for many people at once.',
      },
      {
        route: 'shortener',
        label: 'URL shortener',
        about: 'Short links, followed far more often than they are made.',
      },
      { route: 'shop', label: 'Online shop', about: 'A shop where orders go through a queue.' },
      {
        route: 'orders',
        label: 'Order placed',
        about: 'One order, and three parts of the shop that must all hear about it.',
      },
      {
        route: 'tickets',
        label: 'Tickets oversold',
        about: 'Everyone buys at once, and the same seat is sold twice.',
      },
      {
        route: 'payments',
        label: 'Charged twice',
        about: 'The payment company goes quiet, the checkout asks again, and some pay twice.',
      },
      {
        route: 'clicks',
        label: 'Track every click',
        about: 'Keep up with every click, count it once and lose none.',
      },
      {
        route: 'livechat',
        label: 'Live chat',
        about: 'Everyone sees a message the moment it is said, without asking.',
      },
      { route: 'blank', label: 'Blank canvas', about: 'Write your own requests and build anything.' },
    ],
  },
  {
    title: 'AI',
    problems: [
      {
        route: 'chatbot',
        label: 'Chatbot forgets',
        about: 'It forgets what you tell it. Make it remember.',
      },
      { route: 'sft', label: 'SFT', about: 'Lesson: teach a model from examples.' },
      { route: 'dpo', label: 'DPO', about: 'Lesson: teach it which of two answers is better.' },
      { route: 'rlhf', label: 'RLHF', about: 'Lesson: teach it with a reward.' },
    ],
  },
  {
    title: 'Distributed systems',
    problems: [
      {
        route: 'consistent-hashing',
        label: 'Consistent hashing',
        about: 'Share keys among servers so that few move when one is added.',
      },
      {
        route: 'cache-eviction',
        label: 'Cache eviction',
        about: 'Decide what to throw away when a cache is full.',
      },
      {
        route: 'rate-limiter',
        label: 'Rate limiter',
        about: 'Turn requests away when there are too many.',
      },
      {
        route: 'load-balancing',
        label: 'Load balancing',
        about: 'Pick which server gets the next request.',
      },
      {
        route: 'thread-pool',
        label: 'Thread pool',
        about: 'Do a lot of work with only a few threads.',
      },
    ],
  },
  {
    title: 'DSA',
    problems: [
      {
        route: 'dsa',
        label: 'DSA canvas',
        about: 'Build an algorithm from blocks and watch the values move.',
      },
      {
        route: 'bloom-filter',
        label: 'Bloom filter',
        about: 'Ask “seen this before?” using very little memory.',
      },
      { route: 'autocomplete', label: 'Autocomplete', about: 'Suggest searches as someone types.' },
      { route: 'top-k', label: 'Top K', about: 'Find the most played songs as plays come in.' },
    ],
  },
]

export const groupOf = (type: ComponentType): Group =>
  sections.find((section) => section.components.includes(type))?.group ?? 'users'
