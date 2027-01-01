// Talking to the chatbot. Each message runs the design on the whole conversation
// so far, from the beginning, so the same chat always goes the same way.
import { create } from 'zustand'
import { buildJob } from '../engine/logic/job.ts'
import { errorText } from '../engine/logic/judge.ts'
import type { Call, LogicJob, RequestRun } from '../engine/logic/types.ts'
import type { Project } from '../engine/project.ts'
import { runInSandbox, timeLimitMs, type SandboxResult } from '../sandbox/host.ts'
import { scenarioOf } from '../scenarios/index.ts'
import { useDesignStore } from './designStore.ts'
import { useReviewStore } from './reviewStore.ts'
import { designSignature } from './signature.ts'

export interface Turn {
  text: string
  /** The app server was restarted just before this message. */
  restarted?: boolean
  /** What the design answered, once it has. */
  answer?: string
  /** Why there is no answer. */
  problem?: string
  /** About how many tokens went to the model for it. */
  tokens?: number
}

/** Each message runs them all again, so a chat can't go on for ever. */
export const MAX_TURNS = 40

interface ChatState {
  turns: Turn[]
  /** A restart that counts from the next message. */
  restart: boolean
  running: boolean
  /** Why the chat was cleared, or couldn't go on. */
  notice: string | null
  /** The design the chat is with. */
  ranSignature: string | null
  send: (text: string) => Promise<void>
  restartServer: () => void
  clear: () => void
}

/** One request for each message, in the order they were sent. */
function chatJob(project: Project, turns: Turn[]): LogicJob {
  return {
    ...buildJob(project, scenarioOf(project)),
    requests: turns.map(({ text, restarted }) => ({
      request: { path: '/chat', token: 'you', message: text },
      entry: ['api-gateway', 'load-balancer', 'cdn'],
      ...(restarted && { restarted: ['app-server'] }),
    })),
  }
}

const tokensIn = (call: Call): number =>
  (call.tokens ?? 0) + call.calls.reduce((total, child) => total + tokensIn(child), 0)

function replyOf({ response, trace, error }: RequestRun): Omit<Turn, 'text' | 'restarted'> {
  const tokens = tokensIn(trace)
  const spent = tokens > 0 ? { tokens } : {}
  if (error) return { ...spent, problem: errorText(error) }

  const { status, body } = response!
  const { answer } = (body ?? {}) as { answer?: unknown }
  if (status === 200 && typeof answer === 'string') return { ...spent, answer }
  const said = typeof body === 'string' ? `: ${body}` : ''
  return {
    ...spent,
    problem:
      status === 200
        ? 'It answered 200, but the body isn’t the model’s { answer }.'
        : `It answered ${status}${said}`,
  }
}

function failureText(result: SandboxResult, limitMs: number): string {
  if (result.kind === 'crashed') return `The chat stopped: ${result.message}`
  if (result.kind !== 'timeout') return 'The chat stopped: the sandbox sent the wrong results.'
  return `Stopped after ${limitMs / 1000} seconds. Look for a loop that never ends.`
}

const empty = { turns: [], restart: false, ranSignature: null, notice: null }

export const useChatStore = create<ChatState>()((set, get) => ({
  ...empty,
  running: false,

  send: async (text) => {
    const message = text.trim()
    if (!message || get().running) return

    await useReviewStore.getState().guard(async () => {
      const { project } = useDesignStore.getState()
      const signature = designSignature(project)
      const { turns, restart } = get()
      if (turns.length >= MAX_TURNS) {
        return set({ notice: `That is ${MAX_TURNS} messages. Start a new chat to go on.` })
      }
      const next = [...turns, { text: message, ...(restart && { restarted: true }) }]
      set({ turns: next, restart: false, running: true, notice: null, ranSignature: signature })

      const job = chatJob(project, next)
      const result = await runInSandbox(job)
      // The design may have changed, or the chat been cleared, while it ran.
      if (get().ranSignature !== signature) return set({ running: false })
      if (result.kind !== 'done' || result.runs.length !== next.length) {
        return set({
          running: false,
          turns,
          restart,
          notice: failureText(result, timeLimitMs(job.language)),
        })
      }
      set({
        running: false,
        turns: next.map((turn, i) => ({ ...turn, ...replyOf(result.runs[i]!) })),
      })
    })
  },

  restartServer: () => set({ restart: true }),
  clear: () => set(empty),
}))

// A chat belongs to one design. Replaying it with another would rewrite what was said.
useDesignStore.subscribe(({ project }, before) => {
  const { turns, restart, ranSignature } = useChatStore.getState()
  if (project.scenarioId !== before.project.scenarioId) return useChatStore.setState(empty)
  if (project === before.project || (!turns.length && !restart)) return
  if (designSignature(project) === ranSignature) return
  useChatStore.setState({ ...empty, notice: 'Your design changed, so the chat starts again.' })
})
