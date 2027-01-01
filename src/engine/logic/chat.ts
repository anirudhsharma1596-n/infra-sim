// What the scripted model says in a chat. It knows only what is in the messages
// it was sent: a name, where someone lives, and favourite things.

interface Said {
  role?: unknown
  content?: unknown
}

const SAMPLE = 'This is the model’s sample answer.'

/** One thing the model can be told, and asked about. */
interface Fact {
  /** 'name', 'city' or 'favourite food', as it is said back. */
  about: string
  value: string
}

const NAME = /(?:\bmy name is|\buser['’]s name is)\s+(\p{L}[\p{L}'’-]*)/giu
const CITY = /(?:\bi live in|\buser lives in)\s+(\p{L}[\p{L}'’ -]*?)(?=[.!?,;]|$)/giu
const FAVOURITE = /(?:\bmy|\buser['’]s) favou?rite (\p{L}+) is\s+([^.!?,;]+)/giu

/** The facts a piece of text states, in the order they come. */
function factsIn(text: string): Fact[] {
  const found = [
    ...[...text.matchAll(NAME)].map((match) => ({ at: match.index, about: 'name', value: match[1]! })),
    ...[...text.matchAll(CITY)].map((match) => ({ at: match.index, about: 'city', value: match[1]! })),
    ...[...text.matchAll(FAVOURITE)].map((match) => ({
      at: match.index,
      about: `favourite ${match[1]!.toLowerCase()}`,
      value: match[2]!.trim(),
    })),
  ]
  return found.sort((a, b) => a.at - b.at).map(({ about, value }) => ({ about, value }))
}

/** What the model is asked about, if the text asks for a fact. */
function askedFor(text: string): string | null {
  if (/\bwhat(?:['’]s| is) my name\b|\bdo you (?:know|remember) my name\b|\bwho am i\b/i.test(text)) {
    return 'name'
  }
  if (/\bwhere do i live\b/i.test(text)) return 'city'
  const favourite = /\bwhat(?:['’]s| is) my favou?rite (\p{L}+)/iu.exec(text)
  return favourite ? `favourite ${favourite[1]!.toLowerCase()}` : null
}

const answers = ({ about, value }: Fact) =>
  about === 'name'
    ? `Your name is ${value}.`
    : about === 'city'
      ? `You live in ${value}.`
      : `Your ${about} is ${value}.`

const notes = ({ about, value }: Fact) =>
  about === 'name'
    ? `Nice to meet you, ${value}.`
    : about === 'city'
      ? `Got it: you live in ${value}.`
      : `Got it: your ${about} is ${value}.`

const kept = ({ about, value }: Fact) =>
  about === 'name'
    ? `The user's name is ${value}.`
    : about === 'city'
      ? `The user lives in ${value}.`
      : `The user's ${about} is ${value}.`

const textOf = (message: Said | null | undefined) =>
  typeof message?.content === 'string' ? message.content : ''

/** The latest value of each fact the user, or a summary, has stated. */
function known(messages: Said[]): Map<string, string> {
  const facts = new Map<string, string>()
  for (const message of messages) {
    // The model's own words are not the user's facts.
    if (message?.role !== 'user' && message?.role !== 'system') continue
    for (const { about, value } of factsIn(textOf(message))) facts.set(about, value)
  }
  return facts
}

export function chatAnswer(messages: Said[]): string {
  const last = textOf(messages.at(-1))

  if (/^\s*summari[sz]e\b/i.test(last)) {
    const facts = [...known(messages.slice(0, -1))]
    if (!facts.length) return 'Nothing to remember yet.'
    return facts.map(([about, value]) => kept({ about, value })).join(' ')
  }

  const said = textOf(messages.findLast((message) => message?.role === 'user'))
  const about = askedFor(said)
  if (about) {
    const value = known(messages).get(about)
    const what = about === 'city' ? 'where you live' : `your ${about}`
    return value === undefined
      ? `I don’t know ${what}. You haven’t told me.`
      : answers({ about, value })
  }

  const told = factsIn(said)
  return told.length ? told.map(notes).join(' ') : SAMPLE
}
