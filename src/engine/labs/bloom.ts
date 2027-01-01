// The Bloom filter lab: "have I seen this?" in very little room.
import { z } from 'zod'
import { hash } from '../hash.ts'
import { SimError } from '../logic/errors.ts'
import { defineLab, type LabFunction, type LabTest } from './types.ts'

export const SIZE = 1024
export const HASHES = 5
export const ADDED = 100
export const OTHERS = 10_000
/** Wrong "yes" answers allowed, of OTHERS. */
const MOST_WRONG = 250

const added = Array.from({ length: ADDED }, (_, i) => `user:${i + 1}`)
const others = Array.from({ length: OTHERS }, (_, i) => `guest:${i + 1}`)

/** What theory expects, of OTHERS. */
export const expectedWrong = Math.round((1 - Math.exp((-HASHES * ADDED) / SIZE)) ** HASHES * OTHERS)

interface Filter {
  bits: { length: number; fill: (value: number) => unknown; [index: number]: unknown }
  add: (item: string) => unknown
  has: (item: string) => unknown
}

const answersSchema = z.object({
  length: z.number().int().min(0),
  /** The bits after everything was added, 1 for set. */
  bits: z.array(z.union([z.literal(0), z.literal(1)])).max(SIZE),
  onlyBits: z.boolean(),
  missed: z.number().int().min(0),
  wrongYes: z.number().int().min(0),
  /** The most bits one add set. */
  mostPerAdd: z.number().int().min(0),
  yesAfterClear: z.number().int().min(0),
})
export type BloomAnswers = z.infer<typeof answersSchema>

function ask(load: () => LabFunction, onStep: (step: number) => void): BloomAnswers {
  const filter = load()(SIZE, HASHES) as Filter
  const { bits } = filter ?? {}
  if (typeof filter?.add !== 'function' || typeof filter.has !== 'function') {
    throw new SimError('createFilter must return an object with bits, add and has.')
  }
  if (typeof bits?.length !== 'number' || typeof bits.fill !== 'function') {
    throw new SimError('bits must be an array, one number for each bit.')
  }
  // Asked for again each time: code in another language hands over a copy.
  const read = () => {
    const now = filter.bits
    return Array.from({ length: Math.min(now.length, SIZE) }, (_, i) => now[i])
  }

  let mostPerAdd = 0
  for (const item of added) {
    const before = read()
    filter.add(item)
    const changed = read().filter((bit, i) => bit !== before[i]).length
    mostPerAdd = Math.max(mostPerAdd, changed)
  }
  onStep(1)
  const after = read()
  const missed = added.filter((item) => !filter.has(item)).length
  const wrongYes = others.filter((item) => filter.has(item)).length
  filter.bits.fill(0)
  const yesAfterClear = added.filter((item) => filter.has(item)).length

  return {
    length: bits.length,
    bits: after.map((bit) => (bit ? 1 : 0)),
    onlyBits: after.every((bit) => bit === 0 || bit === 1),
    missed,
    wrongYes,
    mostPerAdd,
    yesAfterClear,
  }
}

const count = (value: number) => value.toLocaleString('en-US')

function judge(answers: BloomAnswers): LabTest[] {
  const { length, onlyBits, missed, wrongYes, mostPerAdd, yesAfterClear } = answers
  const fits = length === SIZE && onlyBits

  return [
    {
      name: 'Never says no to something you added',
      passed: missed === 0,
      detail: `${count(missed)} of the ${ADDED} added were reported missing.`,
    },
    {
      name: `Keeps to its ${count(SIZE)} bits`,
      passed: fits,
      detail: fits
        ? 'One 0 or 1 for each bit.'
        : `bits should hold ${count(SIZE)} numbers, each 0 or 1. It has ${count(length)}.`,
    },
    {
      name: 'Answers from those bits alone',
      passed: yesAfterClear === 0,
      detail: yesAfterClear
        ? `With every bit set to 0, it still said yes to ${count(yesAfterClear)} items, so it is remembering them somewhere else.`
        : 'With every bit set to 0, it says no to everything.',
    },
    {
      name: 'Wrong “yes” answers are rare',
      passed: fits && yesAfterClear === 0 && wrongYes <= MOST_WRONG && missed === 0,
      detail: `${count(wrongYes)} of ${count(OTHERS)} items never added got a yes. About ${count(expectedWrong)} is expected with ${HASHES} bits an item, and ${MOST_WRONG} is allowed. One add set up to ${mostPerAdd}.`,
    },
  ]
}

export const bloomLab = defineLab({
  entry: 'createFilter',
  helpers: { hash },
  ask,
  schema: answersSchema,
  judge,
})
