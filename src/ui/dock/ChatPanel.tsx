import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useChatStore, type Turn } from '../../store/chatStore.ts'
import { count } from '../format.ts'
import { Review } from './Review.tsx'
import { button, primary } from '../buttons.ts'

/** Things worth saying, one click each. */
const SUGGESTIONS = ['My name is Sam.', 'What is my name?', 'I live in Pune.', 'Where do I live?']

const bubble = 'max-w-[80%] rounded-lg border px-3 py-1.5'

export function ChatPanel() {
  const { turns, restart, running, notice } = useChatStore()
  const { send, restartServer, clear } = useChatStore.getState()
  const [text, setText] = useState('')
  const log = useRef<HTMLDivElement>(null)

  // The newest message stays in view.
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight })
  }, [turns, restart, notice])

  function submit(event: FormEvent) {
    event.preventDefault()
    if (running || !text.trim()) return
    void send(text)
    setText('')
  }

  return (
    <div className="flex h-full flex-col gap-2 p-3 text-sm">
      <div ref={log} className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto">
        <p className="text-xs text-muted">
          Talk to your bot. The model is scripted: tell it your name, where you live or a favourite
          thing, and ask. It knows only what your code sends it.
        </p>
        <Review />
        <ol className="flex flex-col gap-2" data-testid="chat" aria-live="polite">
          {turns.map((turn, i) => (
            <Message key={i} turn={turn} />
          ))}
        </ol>
        {restart && <Restarted />}
        {notice && (
          <p role="status" className="font-medium">
            {notice}
          </p>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {SUGGESTIONS.map((suggestion) => (
          <button
            key={suggestion}
            type="button"
            className="cursor-pointer rounded-full border border-tab-chat/40 bg-tab-chat/8 px-3 py-0.5 text-xs text-tab-chat enabled:hover:bg-tab-chat/15 disabled:opacity-45"
            disabled={running}
            onClick={() => void send(suggestion)}
          >
            {suggestion}
          </button>
        ))}
      </div>
      <form className="flex flex-wrap gap-2" onSubmit={submit}>
        <input
          aria-label="Your message"
          className="min-w-40 flex-1 rounded-md border border-line bg-surface px-2.5 py-1 text-ink"
          placeholder="Write a message"
          maxLength={500}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <button type="submit" className={primary} disabled={running}>
          Send
        </button>
        <button type="button" className={button} disabled={restart} onClick={restartServer}>
          Restart server
        </button>
        <button type="button" className={button} onClick={clear}>
          New chat
        </button>
      </form>
    </div>
  )
}

function Restarted() {
  return (
    <p className="border-t border-dashed border-line pt-1 text-center text-xs text-muted">
      The app server restarted. What it held in memory is gone.
    </p>
  )
}

function Message({ turn }: { turn: Turn }) {
  const answered = turn.answer !== undefined || turn.problem !== undefined

  return (
    <li className="flex flex-col gap-1.5">
      {turn.restarted && <Restarted />}
      <p className={`${bubble} self-end border-line bg-page`}>
        <span className="sr-only">You: </span>
        {turn.text}
      </p>
      {!answered && <p className="text-muted">Thinking…</p>}
      {turn.answer !== undefined && (
        <p className={`${bubble} self-start border-line`}>
          <span className="sr-only">Bot: </span>
          {turn.answer}
        </p>
      )}
      {turn.problem !== undefined && (
        <p className={`${bubble} self-start border-fail`}>
          <span aria-hidden="true">⚠ </span>
          {turn.problem}
        </p>
      )}
      {turn.tokens !== undefined && (
        <p className="text-xs text-muted">
          The model was sent about {count(turn.tokens)} tokens (estimate).
        </p>
      )}
    </li>
  )
}
