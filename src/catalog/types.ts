export type Provider = 'aws' | 'azure'

export const componentTypes = [
  'users',
  'api-gateway',
  'cdn',
  'load-balancer',
  'app-server',
  'cache',
  'database',
  'object-storage',
  'ai-model',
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
