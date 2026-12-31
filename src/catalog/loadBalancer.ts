import type { ComponentDef } from './types.ts'

export const loadBalancer: ComponentDef = {
  type: 'load-balancer',
  idPrefix: 'lb',
  label: 'Load balancer',
  name: { aws: 'Application Load Balancer', azure: 'Application Gateway' },
  help: 'Spreads requests over your app servers and stops sending to one that fails its health checks.',
  runtime: 'forward',
  calls: ['app-server'],
}
