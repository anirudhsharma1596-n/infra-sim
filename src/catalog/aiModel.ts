import type { ComponentDef } from './types.ts'

export const aiModel: ComponentDef = {
  type: 'ai-model',
  idPrefix: 'ai',
  label: 'LLM',
  name: { aws: 'Bedrock', azure: 'Microsoft Foundry models' },
  help: 'A large language model. It is slow, costs by the token and can be unavailable, so plan a fallback. Its answers here are scripted.',
  runtime: 'built-in',
  calls: [],
  messages: [`{ op: 'chat', messages, tools }`, `{ op: 'recommend', history }`],
}
