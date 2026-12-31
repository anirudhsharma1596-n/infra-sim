import type { ComponentDef } from './types.ts'

export const appServer: ComponentDef = {
  type: 'app-server',
  idPrefix: 'app',
  label: 'App server',
  name: { aws: 'EC2', azure: 'Virtual Machines' },
  help: 'Runs your application logic, such as reading the cache and database or calling the AI model.',
  runtime: 'user-code',
  calls: 'any',
}
