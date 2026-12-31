import type { ComponentDef } from './types.ts'

export const aiModel: ComponentDef = {
  type: 'ai-model',
  idPrefix: 'ai',
  label: 'AI model',
  name: { aws: 'Bedrock', azure: 'Microsoft Foundry models' },
  help: 'Produces recommendations. It is slower than a database and can be unavailable, so plan a fallback.',
  runtime: 'built-in',
  calls: [],
  messages: [`{ op: 'recommend', history }`],
}
