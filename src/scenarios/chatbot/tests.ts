import type { ComponentType } from '../../catalog/types.ts'
import type { RequestRun, ScenarioTest } from '../../engine/logic/types.ts'
import { visits, wantStatus } from '../checks.ts'

const entry: ComponentType[] = ['api-gateway', 'load-balancer', 'cdn']
const says = (token: string, message: string) => ({ path: '/chat', token, message })

/** The most the answering call may send. This problem's rule, not a model's limit. */
export const BUDGET = 500

const answerOf = (run: RequestRun) => {
  const { answer } = (run.response?.body ?? {}) as { answer?: unknown }
  return typeof answer === 'string' ? answer : ''
}

const answered = (run: RequestRun) =>
  wantStatus(run, 200) ??
  (answerOf(run) ? null : 'The body should be what the model answered: { answer }.')

/** The tokens the last call to the model sent: the one that got the answer. */
const sent = (run: RequestRun) => visits(run, 'ai-model').at(-1)?.tokens ?? 0

export const tests: ScenarioTest[] = [
  {
    id: 'answers',
    name: 'It answers',
    expects: '200, with the model’s answer to “My name is Sam.”',
    request: says('u1', 'My name is Sam.'),
    entry,
    check: (run) =>
      answered(run) ??
      (answerOf(run).includes('Sam') ? null : 'Send the model what the user wrote.'),
  },
  {
    id: 'remembers',
    name: 'It remembers your name',
    expects: 'asked “What is my name?”, it says Sam',
    request: says('u1', 'What is my name?'),
    entry,
    check: (run) =>
      answered(run) ??
      (answerOf(run).includes('Sam')
        ? null
        : 'It doesn’t know. The model keeps nothing between requests, so send it the earlier messages along with the new one.'),
  },
  {
    id: 'restart',
    name: 'It remembers after a restart',
    expects: 'the app server restarts, and it still says Sam',
    request: says('u1', 'What is my name?'),
    entry,
    restarted: ['app-server'],
    check: (run) =>
      answered(run) ??
      (answerOf(run).includes('Sam')
        ? null
        : 'What the app server held in memory was lost when it restarted. Keep chats in a database.'),
  },
  {
    id: 'someone-else',
    name: 'It keeps people apart',
    expects: 'someone else asks, and is not told Sam',
    request: says('u2', 'What is my name?'),
    entry,
    check: (run) =>
      answered(run) ??
      (answerOf(run).includes('Sam')
        ? 'This is someone else, and they were told Sam’s name. Keep each token’s chat apart.'
        : null),
  },
  {
    id: 'long-chat',
    name: 'A long chat stays small',
    expects: `says Priya, sending at most ${BUDGET} tokens to get the answer`,
    request: says('u3', 'What is my name?'),
    entry,
    check: (run) =>
      answered(run) ??
      (answerOf(run).includes('Priya')
        ? null
        : 'The name was said at the start of a long chat, which is in the database under chat:u3. Keep what matters from old messages.') ??
      (sent(run) <= BUDGET
        ? null
        : `The answer took about ${sent(run)} tokens. Don’t send the whole chat: send the newest messages and a short summary of the rest.`),
  },
]
