// The parts of an AI system beside the model itself: embeddings, a vector
// database, the agent and its tools, which are your code on Lambda, and the
// Agent Loop, which is code written for you from the boxes inside it.
import type { ComponentDef } from './types.ts'

export const embeddingModel: ComponentDef = {
  type: 'embedding-model',
  idPrefix: 'embed',
  label: 'Embedding model',
  name: { aws: 'Bedrock', azure: 'Microsoft Foundry models' },
  help: 'Turns text into a vector, so that text with a like meaning can be found. Its vectors here are made up.',
  runtime: 'built-in',
  calls: [],
  messages: [`{ op: 'embed', text }`],
}

export const vectorDb: ComponentDef = {
  type: 'vector-db',
  idPrefix: 'vectors',
  label: 'Vector DB',
  name: { aws: 'RDS + pgvector', azure: 'Azure PostgreSQL + pgvector' },
  help: 'Finds the stored passages nearest to a vector. It is quick only while its index fits in memory.',
  runtime: 'built-in',
  calls: [],
  messages: [`{ op: 'search', vector, k }`, `{ op: 'upsert', id, text, vector }`],
}

const onLambda = {
  name: { aws: 'Lambda', azure: 'Azure Functions' },
  runtime: 'user-code',
  calls: 'any',
} satisfies Partial<ComponentDef>

export const agent: ComponentDef = {
  ...onLambda,
  type: 'agent',
  idPrefix: 'agent',
  label: 'Agent',
  help: 'Your code in a loop: ask the model, run the tool it picks, and ask again until it answers.',
}

export const agentLoop: ComponentDef = {
  ...onLambda,
  type: 'agent-loop',
  idPrefix: 'loop',
  label: 'Agent Loop',
  help: 'Runs the Tools, LLMs, Agents and loops you drag into it, either in the order of their numbers or as its LLM picks them. Its code is written for you.',
  // Only its own steps: see the design rules.
  calls: ['agent', 'agent-loop', 'ai-model', 'tool'],
}

export const tool: ComponentDef = {
  ...onLambda,
  type: 'tool',
  idPrefix: 'tool',
  label: 'Tool',
  help: 'Something an agent can do, such as looking up an order. It is your code too. Give it a description, and the LLM picks it by the words in it.',
}
