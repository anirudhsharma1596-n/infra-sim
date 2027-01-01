// The scripted model in a chat: it knows only what it is sent.
import { describe, expect, it } from 'vitest'
import { createBuiltIn, tokensOf } from '../../src/engine/logic/builtins.ts'

const data = { database: {}, storage: {}, recommendations: [] }
const model = createBuiltIn('ai-model', data)

const user = (content: string) => ({ role: 'user', content })
const bot = (content: string) => ({ role: 'assistant', content })
const system = (content: string) => ({ role: 'system', content })

const reply = (...messages: unknown[]) =>
  (model({ op: 'chat', messages }, 0).body as { answer: string }).answer

describe('a chat', () => {
  it('is answered from what was said earlier in the messages', () => {
    const said = [user('My name is Sam.'), bot('Nice to meet you, Sam.')]

    expect(reply(...said, user('What is my name?'))).toBe('Your name is Sam.')
  })

  it('knows nothing that wasn’t sent', () => {
    expect(reply(user('What is my name?'))).toBe("I don’t know your name. You haven’t told me.")
    // Nothing is kept from one request to the next.
    reply(user('My name is Sam.'))
    expect(reply(user('What is my name?'))).toContain("I don’t know")
  })

  it('notes what it is told', () => {
    expect(reply(user('My name is Sam.'))).toBe('Nice to meet you, Sam.')
    expect(reply(user('I live in Pune.'))).toBe('Got it: you live in Pune.')
    expect(reply(user('My favourite food is masala dosa.'))).toBe(
      'Got it: your favourite food is masala dosa.',
    )
  })

  it('answers where you live and what you like', () => {
    const said = [user('I live in New Delhi, near the park.'), user('My favorite colour is blue!')]

    expect(reply(...said, user('Where do I live?'))).toBe('You live in New Delhi.')
    expect(reply(...said, user("What's my favourite colour?"))).toBe(
      'Your favourite colour is blue.',
    )
    expect(reply(...said, user('What is my favourite food?'))).toBe(
      "I don’t know your favourite food. You haven’t told me.",
    )
  })

  it('goes by the latest thing said', () => {
    const said = [user('My name is Sam.'), user('Actually my name is Meera.')]

    expect(reply(...said, user('Do you remember my name?'))).toBe('Your name is Meera.')
  })

  it('doesn’t take its own words for facts', () => {
    expect(reply(bot('My name is Claude.'), user('What is my name?'))).toContain("I don’t know")
  })

  it('still gives its sample answer to anything else', () => {
    expect(reply(user('Where is my order?'))).toBe('This is the model’s sample answer.')
  })

  it('summarises the facts, and reads them back from a summary', () => {
    const summary = reply(
      user('My name is Priya.'),
      bot('Nice to meet you, Priya.'),
      user('I live in Pune.'),
      user('My favourite season is the monsoon.'),
      user('Summarise this chat.'),
    )

    expect(summary).toBe(
      "The user's name is Priya. The user lives in Pune. The user's favourite season is the monsoon.",
    )
    expect(reply(system(summary), user('What is my name?'))).toBe('Your name is Priya.')
    expect(reply(system(summary), user('Where do I live?'))).toBe('You live in Pune.')
    // A summary of a summary keeps what was in it.
    expect(reply(system(summary), user('Summarize'))).toBe(summary)
  })

  it('says so when there is nothing to summarise', () => {
    expect(reply(user('Hello'), user('Summarise this chat.'))).toBe('Nothing to remember yet.')
  })
})

describe('the size of what is sent', () => {
  it('is about a token for every four characters', () => {
    expect(tokensOf([user('a'.repeat(400))])).toBe(100)
    expect(tokensOf([user('abc'), bot('de')])).toBe(2)
    expect(tokensOf([])).toBe(0)
  })

  it('counts content that isn’t text as it would be sent', () => {
    expect(tokensOf([{ role: 'tool', content: { status: 'shipped' } }])).toBe(5)
    expect(tokensOf([null, 'hello', {}])).toBe(0)
  })
})
