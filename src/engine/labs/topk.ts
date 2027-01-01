// The top-K lab: the most played songs, kept with a small heap.
import { z } from 'zod'
import { SimError } from '../logic/errors.ts'
import { zipf } from './sample.ts'
import { defineLab, type LabFunction, type LabTest } from './types.ts'

export const K = 5
const EVERY = 500

const song = (i: number) => `song ${i + 1}`
/** 2,000 plays. In the last 500 a new song takes off. */
export const plays: readonly string[] = [
  ...zipf(1500, 200, 1, 21, song),
  ...zipf(500, 200, 1, 22, song).map((name, i) => (i % 3 === 0 ? 'new hit' : name)),
]

const entry = z.object({ item: z.string().max(40), count: z.number() })
const answersSchema = z.object({
  /** What the code said after every 500 plays. */
  checkpoints: z
    .array(z.object({ top: z.array(entry).max(50), heap: z.array(entry).max(50) }))
    .length(plays.length / EVERY),
})
export type TopKAnswers = z.infer<typeof answersSchema>
export type Entry = z.infer<typeof entry>

function entries(value: unknown, what: string): Entry[] {
  if (!Array.isArray(value)) throw new SimError(`${what} must be a list of { item, count }.`)
  return value.slice(0, 50).map((found) => {
    const { item, count } = (found ?? {}) as { item?: unknown; count?: unknown }
    if (typeof item !== 'string' || !Number.isFinite(count)) {
      throw new SimError(`${what} must be a list of { item, count }.`)
    }
    return { item: item.slice(0, 40), count: count as number }
  })
}

function ask(load: () => LabFunction, onStep: (step: number) => void): TopKAnswers {
  const ranking = load()(K) as { add?: (item: string) => unknown; top?: () => unknown; heap?: unknown }
  if (typeof ranking?.add !== 'function' || typeof ranking.top !== 'function') {
    throw new SimError('createTopK must return an object with heap, add and top.')
  }

  const checkpoints: TopKAnswers['checkpoints'] = []
  plays.forEach((item, i) => {
    ranking.add!(item)
    if ((i + 1) % EVERY === 0) {
      checkpoints.push({
        top: entries(ranking.top!(), 'top()'),
        heap: entries(ranking.heap, 'heap'),
      })
      onStep(checkpoints.length)
    }
  })
  return { checkpoints }
}

/** The true counts after the first `length` plays. */
export function countsAfter(length: number): Map<string, number> {
  const counts = new Map<string, number>()
  for (const item of plays.slice(0, length)) counts.set(item, (counts.get(item) ?? 0) + 1)
  return counts
}

const named = (list: Entry[]) => list.map((item) => `${item.item} (${item.count})`).join(', ')
const same = (a: string[], b: string[]) => a.toSorted().join() === b.toSorted().join()

function judge({ checkpoints }: TopKAnswers): LabTest[] {
  const marked = checkpoints.map((point, i) => {
    const played = (i + 1) * EVERY
    return { ...point, played, counts: countsAfter(played) }
  })

  // Songs can tie, so what is compared is how often they were played.
  const notTop = marked.find(({ top, counts }) => {
    const most = [...counts.values()].sort((a, b) => b - a).slice(0, K)
    const theirs = top.map((item) => counts.get(item.item) ?? 0).sort((a, b) => b - a)
    return theirs.join() !== most.join() || new Set(top.map((item) => item.item)).size !== K
  })
  const miscounted = marked.find(({ top, counts }) =>
    top.some((item) => counts.get(item.item) !== item.count),
  )
  const unsorted = marked.find(({ top }) =>
    top.some((item, i) => i > 0 && item.count > top[i - 1]!.count),
  )
  const wrongSize = marked.find(({ heap }) => heap.length !== K)
  const disordered = marked.find(({ heap }) =>
    heap.some((item, i) => i > 0 && heap[(i - 1) >> 1]!.count > item.count),
  )
  const differs = marked.find(
    ({ heap, top }) =>
      !same(
        heap.map((item) => item.item),
        top.map((item) => item.item),
      ),
  )

  return [
    {
      name: `Finds the ${K} most played`,
      passed: !notTop,
      detail: notTop
        ? `After ${notTop.played} plays it said ${named(notTop.top) || 'nothing'}.`
        : 'Right at every check, including the song that took off late.',
    },
    {
      name: 'Counts them right, most played first',
      passed: !notTop && !miscounted && !unsorted,
      detail: miscounted
        ? `After ${miscounted.played} plays a count was wrong: ${named(miscounted.top)}.`
        : unsorted
          ? `After ${unsorted.played} plays they weren’t in order: ${named(unsorted.top)}.`
          : 'Every count matches.',
    },
    {
      name: `Keeps a heap of just ${K}`,
      passed: !wrongSize && !differs,
      detail: wrongSize
        ? `After ${wrongSize.played} plays the heap held ${wrongSize.heap.length}.`
        : differs
          ? `After ${differs.played} plays the heap held other songs than top() listed.`
          : 'The heap holds exactly the songs listed.',
    },
    {
      name: 'Keeps the least played of them on top',
      passed: !wrongSize && !disordered,
      detail: disordered
        ? `After ${disordered.played} plays a song sat above one with fewer plays.`
        : wrongSize
          ? `Fix the heap’s size first.`
          : 'Each song has no more plays than the two under it.',
    },
  ]
}

export const topKLab = defineLab({ entry: 'createTopK', ask, schema: answersSchema, judge })
