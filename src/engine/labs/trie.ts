// The autocomplete lab: a trie that suggests the most popular words first.
import { z } from 'zod'
import { SimError } from '../logic/errors.ts'
import { defineLab, type LabFunction, type LabTest } from './types.ts'

export const SUGGESTIONS = 3

/** Search phrases and how often each is searched for. No two are equally popular. */
export const words: [string, number][] = [
  ['car', 50],
  ['card', 80],
  ['care', 70],
  ['cargo', 20],
  ['carbon', 30],
  ['cart', 90],
  ['cat', 100],
  ['catalog', 60],
  ['dog', 95],
  ['door', 40],
  ['dot', 10],
  ['data', 85],
  ['database', 75],
  ['date', 65],
]
/** The word that becomes the most popular, and how popular. */
export const riser: [string, number] = ['cargo', 200]

const startsOf = (word: string) => Array.from(word, (_, i) => word.slice(0, i + 1))
/** Every way a word can be started: what there should be a node for. */
export const prefixes = [...new Set(words.flatMap(([word]) => startsOf(word)))].sort()

export function best(prefix: string, k: number, known = new Map(words)): string[] {
  return [...known]
    .filter(([word]) => word.startsWith(prefix))
    .sort((a, b) => b[1] - a[1])
    .slice(0, k)
    .map(([word]) => word)
}

interface TrieNode {
  next?: Record<string, TrieNode>
  weight?: unknown
}
interface Trie {
  root: TrieNode
  add: (word: string, weight: number) => unknown
  suggest: (prefix: string, k: number) => unknown
}

const MAX_NODES = 300
const text = z.string().max(40)
const list = z.array(text).max(40)

const answersSchema = z.object({
  /** Each node below the root: the letters leading to it, and its weight. */
  nodes: z.array(z.tuple([text, z.number().nullable()])).max(MAX_NODES),
  results: z.array(z.tuple([text, list])).max(prefixes.length),
  unknown: list,
  risen: list,
})
export type TrieAnswers = z.infer<typeof answersSchema>

function walk(node: TrieNode, path: string, found: TrieAnswers['nodes']) {
  for (const [letter, child] of Object.entries(node?.next ?? {})) {
    // A limit, so a trie that loops back on itself still ends.
    if (found.length >= MAX_NODES || path.length >= 20) return
    const at = `${path}${letter}`.slice(0, 40)
    found.push([at, typeof child?.weight === 'number' ? child.weight : null])
    walk(child, at, found)
  }
}

function ask(load: () => LabFunction): TrieAnswers {
  const trie = load()() as Trie
  if (typeof trie?.add !== 'function' || typeof trie.suggest !== 'function' || !trie.root) {
    throw new SimError('createTrie must return an object with root, add and suggest.')
  }
  const suggest = (prefix: string) => {
    const found = trie.suggest(prefix, SUGGESTIONS)
    if (!Array.isArray(found)) throw new SimError('suggest must return a list of words.')
    return found.slice(0, 40).map((word) => String(word).slice(0, 40))
  }

  for (const [word, weight] of words) trie.add(word, weight)
  const nodes: TrieAnswers['nodes'] = []
  walk(trie.root, '', nodes)
  const results = prefixes.map((prefix): [string, string[]] => [prefix, suggest(prefix)])
  const unknown = suggest('zebra')
  trie.add(...riser)
  return { nodes, results, unknown, risen: suggest('car') }
}

const quoted = (list: string[]) => (list.length ? list.join(', ') : 'nothing')

function judge({ nodes, results, unknown, risen }: TrieAnswers): LabTest[] {
  const stray = results.find(([prefix, found]) => found.some((word) => !word.startsWith(prefix)))
  const wrong = results.find(
    ([prefix, found]) => found.join() !== best(prefix, SUGGESTIONS).join(),
  )
  const long = results.find(([, found]) => found.length > SUGGESTIONS)

  const weights = new Map(words)
  const built = new Map(nodes)
  const missing = prefixes.find((prefix) => !built.has(prefix))
  const extra = nodes.find(([path]) => !prefixes.includes(path))
  const misweighted = prefixes.find(
    (prefix) => built.has(prefix) && built.get(prefix) !== (weights.get(prefix) ?? null),
  )
  let shape = ''
  if (missing) shape = `There is no node for “${missing}”.`
  else if (extra) shape = `There is a node for “${extra[0]}”, which starts no word.`
  else if (misweighted) {
    shape = `“${misweighted}” has weight ${built.get(misweighted)}. A word keeps its weight, and other nodes have none.`
  } else if (nodes.length !== prefixes.length) shape = 'Some node appears twice.'

  const found = results.some(([, words]) => words.length > 0)

  return [
    {
      name: 'Builds a trie: one node for each shared start',
      passed: !shape,
      detail: shape || `${prefixes.length} nodes hold all ${words.length} words.`,
    },
    {
      name: 'Suggests only words that start with what was typed',
      passed: found && !stray,
      detail: stray
        ? `For “${stray[0]}” it suggested ${quoted(stray[1])}.`
        : found
          ? `Checked with all ${prefixes.length} starts.`
          : 'It never suggested anything.',
    },
    {
      name: 'Puts the most popular first',
      passed: !wrong,
      detail: wrong
        ? `For “${wrong[0]}” it gave ${quoted(wrong[1])}. The most popular are ${quoted(best(wrong[0], SUGGESTIONS))}.`
        : 'The right words, in the right order.',
    },
    {
      name: `Gives no more than ${SUGGESTIONS}, and nothing for an unknown start`,
      passed: found && !long && unknown.length === 0,
      detail: long
        ? `For “${long[0]}” it gave ${long[1].length}.`
        : `For “zebra” it gave ${quoted(unknown)}.`,
    },
    {
      name: 'Notices a word getting more popular',
      passed: risen[0] === riser[0],
      detail: `After “${riser[0]}” was added again with weight ${riser[1]}, “car” gave ${quoted(risen)}.`,
    },
  ]
}

export const trieLab = defineLab({ entry: 'createTrie', ask, schema: answersSchema, judge })
