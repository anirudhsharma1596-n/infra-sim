import {
  IconApi,
  IconArrowsSplit,
  IconBolt,
  IconBraces,
  IconBrain,
  IconBroadcast,
  IconBucket,
  IconCircuitBreaker,
  IconCreditCard,
  IconDatabase,
  IconDatabaseSearch,
  IconLogs,
  IconMail,
  IconPlugConnected,
  IconRobot,
  IconServer,
  IconShieldLock,
  IconStack2,
  IconTable,
  IconTool,
  IconTopologyRing,
  IconTrafficLights,
  IconUsers,
  IconVectorTriangle,
  IconWorld,
  type Icon,
} from '@tabler/icons-react'
import type { ComponentType } from '../catalog/types.ts'
import { groupOf, type Group } from './nav/sections.ts'

const icons: Record<ComponentType, Icon> = {
  users: IconUsers,
  'api-gateway': IconApi,
  cdn: IconWorld,
  'load-balancer': IconArrowsSplit,
  'rate-limiter': IconTrafficLights,
  'circuit-breaker': IconCircuitBreaker,
  'app-server': IconServer,
  cache: IconBolt,
  'object-storage': IconBucket,
  queue: IconStack2,
  payment: IconCreditCard,
  notifications: IconBroadcast,
  stream: IconLogs,
  websocket: IconPlugConnected,
  'email-sms': IconMail,
  'virtual-network': IconShieldLock,
  database: IconTable,
  postgres: IconDatabase,
  mongodb: IconBraces,
  cassandra: IconTopologyRing,
  agent: IconRobot,
  'ai-model': IconBrain,
  'embedding-model': IconVectorTriangle,
  'vector-db': IconDatabaseSearch,
  tool: IconTool,
}

const tones: Record<Group, string> = {
  users: 'border-group-users bg-group-users/10 text-group-users',
  cloud: 'border-group-cloud bg-group-cloud/10 text-group-cloud',
  databases: 'border-group-databases bg-group-databases/10 text-group-databases',
  ai: 'border-group-ai bg-group-ai/10 text-group-ai',
}

/** A component's picture, in its menu's colour. The name beside it says the same. */
export function ComponentIcon({ type, size }: { type: ComponentType; size: 'box' | 'menu' }) {
  const Picture = icons[type]
  const group = groupOf(type)
  return (
    <span
      aria-hidden="true"
      data-group={group}
      className={`flex shrink-0 items-center justify-center rounded-md border ${tones[group]} ${
        size === 'box' ? 'size-7' : 'size-6'
      }`}
    >
      <Picture size={size === 'box' ? 18 : 16} stroke={1.75} />
    </span>
  )
}
