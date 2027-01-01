// The chatbot's traffic. The number of users is made up, and the app says so.
import type { ScenarioLoad } from '../../engine/load/types.ts'
import { longChat } from './data.ts'

export const load: ScenarioLoad = {
  requests: [
    {
      name: 'chat',
      label: 'Chat',
      p99Ms: 3000,
      responseKb: 1,
      entry: ['api-gateway', 'load-balancer', 'cdn'],
      samples: [
        { path: '/chat', token: 'ann', message: 'What is my name?' },
        { path: '/chat', token: 'ben', message: 'What is my name?' },
      ],
      varies: 'users',
      // Measured once the chat has had a turn, so a summary made once isn't
      // counted on every message.
      turns: 2,
    },
  ],
  audience: { videos: 1, users: 10_000, skew: 0.8 },
  maxErrorRate: 0.001,
  countsTokens: true,
  data: {
    database: { 'chat:ann': longChat('Ann'), 'chat:ben': longChat('Ben') },
    storage: {},
  },
}
