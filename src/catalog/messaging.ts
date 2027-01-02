// A queue, a way to tell many at once, a log that keeps every event, a
// connection that stays open, and the outside companies whose slowness they hide.
import type { ComponentDef } from './types.ts'

export const queue: ComponentDef = {
  type: 'queue',
  idPrefix: 'queue',
  label: 'Queue',
  name: { aws: 'Amazon SQS', azure: 'Azure Service Bus' },
  help: 'Holds messages until a server is ready for them. Sending one returns at once, and the server it points to does the work afterwards.',
  runtime: 'built-in',
  calls: ['app-server', 'tool', 'agent', 'agent-loop'],
  messages: ['{ …your message }'],
}

export const payment: ComponentDef = {
  type: 'payment',
  idPrefix: 'pay',
  label: 'Payment provider',
  name: { aws: 'Outside AWS', azure: 'Outside Azure' },
  help: 'Another company that takes the money. It is slow, and not yours to speed up. It can say no, fail, or take the money and lose the answer: set how often below. Send the same key when you try again, so nothing is taken twice.',
  runtime: 'built-in',
  calls: [],
  messages: ["{ op: 'charge', order, amount, key }"],
}

export const notifications: ComponentDef = {
  type: 'notifications',
  idPrefix: 'topic',
  label: 'Notifications',
  name: { aws: 'Amazon SNS', azure: 'Azure Service Bus topics' },
  help: 'Send it one message, and everything it points to gets its own copy. Sending returns at once. Amazon SNS can also send texts and emails itself; here a provider does that, so you can see what happens when it is slow or down.',
  runtime: 'built-in',
  calls: ['queue', 'app-server', 'tool', 'agent', 'agent-loop'],
  messages: ['{ …your message }'],
}

export const stream: ComponentDef = {
  type: 'stream',
  idPrefix: 'stream',
  label: 'Kafka',
  name: { aws: 'Amazon MSK', azure: 'Azure Event Hubs' },
  help: 'Keeps every event, in partitions. Each box it points to reads all of them at its own pace, one at a time in each partition, and can read them again. Events with the same key go to the same partition, so they stay in order.',
  runtime: 'built-in',
  calls: ['app-server', 'tool', 'agent', 'agent-loop'],
  messages: ['{ key, value }'],
}

export const websocket: ComponentDef = {
  type: 'websocket',
  idPrefix: 'socket',
  label: 'WebSocket',
  name: { aws: 'API Gateway WebSocket', azure: 'Azure Web PubSub' },
  help: 'Keeps a connection open to each user, so a server can send to them without being asked. Every connect, disconnect and message goes to the one box it points to. To send, a server calls it, so draw an arrow back.',
  // Passes on what users send. What servers send through it is a message.
  runtime: 'forward',
  calls: ['load-balancer', 'app-server', 'tool', 'agent', 'agent-loop'],
  messages: ['{ to: connection, data }'],
}

export const emailSms: ComponentDef = {
  type: 'email-sms',
  idPrefix: 'mail',
  label: 'Email and SMS',
  name: { aws: 'Outside AWS', azure: 'Outside Azure' },
  help: 'Another company that sends your emails and texts. It takes a moment, and can be down.',
  runtime: 'built-in',
  calls: [],
  messages: ["{ op: 'email', to, text }", "{ op: 'sms', to, text }"],
}
