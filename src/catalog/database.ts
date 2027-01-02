import type { ComponentDef } from './types.ts'

export const database: ComponentDef = {
  type: 'database',
  idPrefix: 'db',
  label: 'Database',
  name: { aws: 'DynamoDB', azure: 'Cosmos DB' },
  help: 'A key-value store for records. With add, or put with onlyIf, it checks and writes in one step, and answers 409 rather than write over someone else’s change. onlyIf names the fields that must still be the same, or is \'missing\' if nothing may be there.',
  runtime: 'built-in',
  calls: [],
  messages: [
    `{ op: 'get', key }`,
    `{ op: 'put', key, value }`,
    `{ op: 'put', key, value, onlyIf }`,
    `{ op: 'add', key, field, amount, min }`,
    `{ op: 'addItem', key, item }`,
    `{ op: 'removeItem', key, item }`,
    `{ op: 'delete', key }`,
  ],
}
