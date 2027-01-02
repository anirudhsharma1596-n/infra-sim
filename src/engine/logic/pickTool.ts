// How the scripted model chooses tools: by the words a question shares with a
// tool's id, name and description. Nothing is understood, so nothing is guessed.

/** Words that say nothing about which tool is wanted. */
const SKIPPED = new Set(
  (
    'a an the and or but of to for from in on at by with as is are was be it its this that these ' +
    'those me my we our you your can could would will please do does what which who how when ' +
    'where some any all then them there into about one tool'
  ).split(' '),
)

/** "orders" → "order", "queries" → "query", "addresses" → "address". */
function singular(word: string): string {
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`
  if (/(ch|sh|x|ss)es$/.test(word)) return word.slice(0, -2)
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1)
  return word
}

/** The words that count: as written, and in the form they are compared in. */
function termsOf(text: string): { word: string; stem: string }[] {
  return text
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 1 && !SKIPPED.has(word))
    .map((word) => ({ word, stem: singular(word) }))
    .filter(({ stem }) => !SKIPPED.has(stem))
}

export interface Described {
  id: string
  name?: string
  description?: string
}

export interface Picked {
  id: string
  /** The words of the question that the tool shares. */
  words: string[]
}

/** The tools the question has words for, in the order it says them. */
export function pickTools(question: string, tools: Described[]): Picked[] {
  const asked = termsOf(question)
  return tools
    .map(({ id, name = '', description = '' }) => {
      const known = new Set(termsOf(`${id} ${name} ${description}`).map((term) => term.stem))
      const seen = new Set<string>()
      let first = -1
      const words = asked.flatMap(({ word, stem }, position) => {
        if (!known.has(stem) || seen.has(stem)) return []
        seen.add(stem)
        if (first < 0) first = position
        return [word]
      })
      return { id, words, first }
    })
    .filter((tool) => tool.words.length > 0)
    .sort((a, b) => a.first - b.first || b.words.length - a.words.length)
    .map(({ id, words }) => ({ id, words }))
}
