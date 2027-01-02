export type Provider = 'aws' | 'azure'

export const componentTypes = [
  'users',
  'api-gateway',
  'cdn',
  'load-balancer',
  'rate-limiter',
  'circuit-breaker',
  'websocket',
  'app-server',
  'cache',
  'database',
  'postgres',
  'mongodb',
  'cassandra',
  'object-storage',
  'ai-model',
  'embedding-model',
  'vector-db',
  'agent',
  'agent-loop',
  'tool',
  'queue',
  'notifications',
  'stream',
  'payment',
  'email-sms',
  'algorithm',
  'virtual-network',
] as const

export type ComponentType = (typeof componentTypes)[number]

export interface ComponentDef {
  type: ComponentType
  /** Start of each id, which user code will refer to: db, db2 and so on. */
  idPrefix: string
  /** Name that is the same on every provider. */
  label: string
  /** The provider's product name. */
  name: Record<Provider, string>
  help: string
  /** 'forward' passes a request on unchanged. 'setting' handles no requests. */
  runtime: 'source' | 'user-code' | 'built-in' | 'forward' | 'setting'
  /** What this component may call. An empty list means it only answers. */
  calls: 'any' | readonly ComponentType[]
  /** The messages a built-in component understands, as written in code. */
  messages?: readonly string[]
}

/** The components that store records and answer the same get and put. */
const databaseTypes: readonly ComponentType[] = ['database', 'postgres', 'mongodb', 'cassandra']

export const isDatabase = (type: ComponentType) => databaseTypes.includes(type)

/** The components whose code runs on AWS Lambda. */
export const isFunction = (type: ComponentType) =>
  type === 'agent' || type === 'agent-loop' || type === 'tool'

/** Database operations that change what is held. */
const changes = ['put', 'add', 'addItem', 'removeItem', 'delete']

/** Whether a call changes what a store holds, as writes are counted apart. */
export function sideOf(type: ComponentType, op: string | undefined): 'read' | 'write' {
  const writes =
    (isDatabase(type) && op !== undefined && changes.includes(op)) ||
    (type === 'vector-db' && op === 'upsert')
  return writes ? 'write' : 'read'
}
