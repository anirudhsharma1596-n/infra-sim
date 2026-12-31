import type { ComponentDef } from './types.ts'

export const apiGateway: ComponentDef = {
  type: 'api-gateway',
  idPrefix: 'gateway',
  label: 'API gateway',
  name: { aws: 'API Gateway', azure: 'API Management' },
  help: 'The front door for API calls. It checks each request, such as its login token, and passes it on.',
  runtime: 'user-code',
  calls: 'any',
}
