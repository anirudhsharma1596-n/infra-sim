// A queue and the outside company whose slowness it hides.
import type { ComponentDef } from './types.ts'

export const queue: ComponentDef = {
  type: 'queue',
  idPrefix: 'queue',
  label: 'Queue',
  name: { aws: 'Amazon SQS', azure: 'Azure Service Bus' },
  help: 'Holds messages until a server is ready for them. Sending one returns at once, and the server it points to does the work afterwards.',
  runtime: 'built-in',
  calls: ['app-server', 'tool', 'agent'],
  messages: ['{ …your message }'],
}

export const payment: ComponentDef = {
  type: 'payment',
  idPrefix: 'pay',
  label: 'Payment provider',
  name: { aws: 'Outside AWS', azure: 'Outside Azure' },
  help: 'Another company that takes the money. It is slow, and not yours to speed up.',
  runtime: 'built-in',
  calls: [],
  messages: ["{ op: 'charge', order, amount }"],
}
