import type { ComponentDef } from './types.ts'

export const objectStorage: ComponentDef = {
  type: 'object-storage',
  idPrefix: 'storage',
  label: 'Object storage',
  name: { aws: 'S3', azure: 'Blob Storage' },
  help: 'Stores large files, such as video.',
  runtime: 'built-in',
  calls: [],
  messages: [`{ op: 'get', key }`, `{ op: 'put', key, value }`],
}
