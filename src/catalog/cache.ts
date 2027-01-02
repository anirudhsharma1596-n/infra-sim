import type { ComponentDef } from './types.ts'

export const cache: ComponentDef = {
  type: 'cache',
  idPrefix: 'cache',
  label: 'Cache',
  name: { aws: 'ElastiCache', azure: 'Azure Managed Redis' },
  help: 'Holds recently used data in memory. A hit saves a trip to the database.',
  runtime: 'built-in',
  calls: [],
  messages: [
    `{ op: 'get', key }`,
    `{ op: 'set', key, value, ttlSeconds }`,
    `{ op: 'delete', key }`,
  ],
}
