import type { ComponentDef } from './types.ts'

export const users: ComponentDef = {
  type: 'users',
  idPrefix: 'users',
  label: 'Users',
  name: { aws: 'Users', azure: 'Users' },
  help: 'Where every request starts. Users can call the CDN, the API gateway or a load balancer.',
  runtime: 'source',
  calls: ['cdn', 'api-gateway', 'load-balancer', 'rate-limiter', 'websocket'],
}
