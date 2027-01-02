// Rewrites a component's id where code names it, and nowhere else: in
// `send('id', …)`, in a list of `tools`, and where `.tool` is compared with it.
// The code is only split into words and strings here, never run.
import type { Language } from './project.ts'

interface Token {
  kind: 'word' | 'string' | 'punct'
  /** For a string, what is between its quotes. */
  text: string
  /** Where `text` sits in the code. */
  start: number
  end: number
}

const WORD = /[A-Za-z0-9_$]+/y
const OPERATOR = /===|!==|==|!=|./y

/** Whether a `/` here starts a regular expression rather than divides. */
const regexMayStart = (before: Token | undefined) =>
  !before ||
  (before.kind === 'punct' && !')]}'.includes(before.text)) ||
  (before.kind === 'word' && ['return', 'typeof', 'case'].includes(before.text))

/** Where a regular expression starting at `from` ends. Never past its line. */
function regexEnd(code: string, from: number): number {
  let inClass = false
  let i = from + 1
  for (; i < code.length && code[i] !== '\n'; i += 1) {
    if (code[i] === '\\') i += 1
    else if (code[i] === '[') inClass = true
    else if (code[i] === ']') inClass = false
    else if (code[i] === '/' && !inClass) return i + 1
  }
  return i
}

function tokensIn(code: string, language: Language): Token[] {
  const python = language === 'python'
  const tokens: Token[] = []
  const take = (kind: Token['kind'], start: number, end: number) =>
    tokens.push({ kind, text: code.slice(start, end), start, end })
  const after = (text: string, from: number) => {
    const at = code.indexOf(text, from)
    return at < 0 ? code.length : at
  }

  let i = 0
  while (i < code.length) {
    const char = code[i]!
    if (/\s/.test(char)) {
      i += 1
    } else if (python ? char === '#' : code.startsWith('//', i)) {
      i = after('\n', i)
    } else if (!python && code.startsWith('/*', i)) {
      i = after('*/', i + 2) + 2
    } else if (char === '"' || char === "'" || (!python && char === '`')) {
      const long = python && code.startsWith(char.repeat(3), i)
      const quote = long ? char.repeat(3) : char
      const start = i + quote.length
      let end = start
      while (end < code.length && !code.startsWith(quote, end)) {
        if (code[end] === '\\') end += 1
        else if (code[end] === '\n' && !long && char !== '`') break
        end += 1
      }
      take('string', start, end)
      i = code.startsWith(quote, end) ? end + quote.length : end
    } else if (!python && char === '/' && regexMayStart(tokens.at(-1))) {
      i = regexEnd(code, i)
    } else {
      WORD.lastIndex = OPERATOR.lastIndex = i
      const word = WORD.exec(code)?.[0]
      const text = word ?? OPERATOR.exec(code)![0]
      take(word ? 'word' : 'punct', i, i + text.length)
      i += text.length
    }
  }
  return tokens
}

const COMPARE = ['===', '!==', '==', '!=']

/** The strings that name the component `id`. */
function namesOf(tokens: Token[], id: string): Token[] {
  const found = new Set<Token>()
  const is = (at: number, text: string) => tokens[at]?.kind === 'punct' && tokens[at]!.text === text
  const take = (at: number) => {
    const token = tokens[at]
    if (token?.kind === 'string' && token.text === id) found.add(token)
  }

  tokens.forEach((token, i) => {
    if (token.kind === 'word' && token.text === 'send' && is(i + 1, '(')) take(i + 2)

    if (token.kind !== 'punct' && token.text === 'tools') {
      if ((is(i + 1, ':') || is(i + 1, '=')) && is(i + 2, '[')) {
        for (let at = i + 3; at < tokens.length && !is(at, ']'); at += 1) take(at)
      }
    }

    // reply.body.tool, reply['body']['tool'] and reply['body'].get('tool').
    if (token.text !== 'tool') return
    let next: number | null = null
    if (token.kind === 'word' && is(i - 1, '.')) next = i + 1
    else if (token.kind === 'string' && is(i - 1, '[') && is(i + 1, ']')) next = i + 2
    else if (token.kind === 'string' && tokens[i - 2]?.text === 'get' && is(i + 1, ')'))
      next = i + 2
    if (next !== null && COMPARE.includes(tokens[next]?.text ?? '')) take(next + 1)
  })
  return [...found]
}

export function renameInCode(code: string, from: string, to: string, language: Language): string {
  // From the end, so that the places still to change don't move.
  return namesOf(tokensIn(code, language), from)
    .sort((a, b) => b.start - a.start)
    .reduce((text, { start, end }) => text.slice(0, start) + to + text.slice(end), code)
}
