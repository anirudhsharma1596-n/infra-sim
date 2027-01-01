import type { Scenario } from '../../engine/logic/types.ts'
import type { Project } from '../../engine/project.ts'
import { data } from './data.ts'
import { load } from './load.ts'
import { pythonStarterCode, starterCode } from './starter.ts'
import { tests } from './tests.ts'

const box = (id: string, type: Project['nodes'][number]['type'], x: number) => ({
  id,
  type,
  x,
  y: 0,
  params: { aws: {}, azure: {} },
})

export const chatbot: Scenario = {
  id: 'chatbot',
  title: 'Chatbot forgets',
  brief:
    'This chatbot forgets everything you tell it. Talk to it on the Chat tab, then make it remember.',
  requestNotes: [
    'Each request is `{ path: \'/chat\', token, message }`, and the answer is what the model said.',
    'The model is scripted. It understands `My name is …`, `I live in …` and `My favourite … is …`, and questions about them.',
    'Asked to `Summarise this chat.`, it keeps those facts in a few words, which you can send back in a message with role `system`.',
  ],

  /** Wired up already: the learner's job is to stop it forgetting. */
  createProject(): Project {
    return {
      version: 1,
      scenarioId: 'chatbot',
      provider: 'aws',
      seed: 1,
      nodes: [
        box('users', 'users', 0),
        box('gateway', 'api-gateway', 240),
        box('app', 'app-server', 480),
        box('ai', 'ai-model', 720),
      ],
      edges: [
        { from: 'users', to: 'gateway' },
        { from: 'gateway', to: 'app' },
        { from: 'app', to: 'ai' },
      ],
      traffic: {
        rps: 50,
        mix: { chat: 1 },
        durationS: 60,
        pattern: 'steady',
        averageRps: 5,
      },
      failures: [],
      requests: [],
      records: '',
    }
  },

  tests,
  data,
  starterCode,
  python: { starterCode: pythonStarterCode },
  budgetUsd: 2_300,
  load,
  notes: {
    database: "It already holds a long chat for u3, under 'chat:u3'.",
    'ai-model': 'It keeps nothing between requests. It knows only what you send it.',
  },
}
