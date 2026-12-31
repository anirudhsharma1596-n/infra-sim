import type { ComponentDef } from './types.ts'

export const virtualNetwork: ComponentDef = {
  type: 'virtual-network',
  idPrefix: 'vpc',
  label: 'Virtual network',
  name: { aws: 'VPC', azure: 'Virtual Network' },
  help: 'The private network your servers and caches live in. It has no arrows: its settings decide the zones and what can reach what.',
  runtime: 'setting',
  calls: [],
}
