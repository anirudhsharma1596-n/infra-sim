import type { ComponentDef } from './types.ts'

export const database: ComponentDef = {
  type: 'database',
  idPrefix: 'db',
  label: 'Database',
  name: { aws: 'DynamoDB', azure: 'Cosmos DB' },
  help: 'A key-value store for records such as the movie catalog and watch history.',
  runtime: 'built-in',
  calls: [],
  messages: [`{ op: 'get', key }`, `{ op: 'put', key, value }`],
}
