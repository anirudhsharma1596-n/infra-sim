// The supervised fine tuning lesson: learn from an answer someone wrote.
import { z } from 'zod'
import {
  asScores,
  close,
  rounded,
  scoresSchema,
  softmax,
  START_SCORES,
} from './model.ts'
import { defineLab, type LabFunction, type LabTest } from './types.ts'

export const STEPS = 40
export const RATE = 0.5
/** The answer a person wrote as the example to follow. */
export const SHOWN = 0

const probes = [
  { scores: [0, 0, 0, 0], shown: 1, rate: 1 },
  { scores: [2, -1, 0.5, 0], shown: 2, rate: 0.3 },
  // Already certain of the answer shown.
  { scores: [30, 0, 0, 0], shown: 0, rate: 1 },
]

/** One step of gradient descent on the cross-entropy loss. */
export const exact = (scores: number[], shown: number, rate: number) => {
  const p = softmax(scores)
  return scores.map((score, i) => score - rate * (p[i]! - (i === shown ? 1 : 0)))
}

const answersSchema = z.object({
  /** The scores after each step, starting before the first. */
  path: z.array(scoresSchema).length(STEPS + 1),
  probes: z.array(scoresSchema).length(probes.length),
})
export type SftAnswers = z.infer<typeof answersSchema>

function ask(load: () => LabFunction): SftAnswers {
  const step = load()
  const take = (scores: number[], shown: number, rate: number) =>
    asScores(step([...scores], shown, rate), 'sftStep')

  const path = [START_SCORES]
  for (let i = 0; i < STEPS; i++) path.push(take(path.at(-1)!, SHOWN, RATE))
  return { path, probes: probes.map((p) => take(p.scores, p.shown, p.rate)) }
}

function judge({ path, probes: got }: SftAnswers): LabTest[] {
  const first = probes.slice(0, 2).map((probe, i) => ({ ...probe, out: got[i]! }))
  const raises = first.every(({ scores, shown, out }) => out[shown]! > scores[shown]!)
  const lowers = first.every(({ scores, shown, out }) =>
    out.every((score, i) => i === shown || score < scores[i]!),
  )
  const off = probes.findIndex((p, i) => !close(got[i]!, exact(p.scores, p.shown, p.rate)))
  const sure = close(got[2]!, probes[2]!.scores)
  const final = softmax(path.at(-1)!)[SHOWN]!

  return [
    {
      name: 'Raises the score of the answer shown',
      passed: raises,
      detail: raises ? 'It went up.' : 'The shown answer’s score didn’t go up.',
    },
    {
      name: 'Lowers every other score',
      passed: lowers,
      detail: lowers
        ? 'The others went down, the likeliest the most.'
        : 'Every other answer’s score should go down.',
    },
    {
      name: 'Takes the cross-entropy step',
      passed: off < 0,
      detail:
        off < 0
          ? 'score − rate × (p − 1) for the answer shown, score − rate × p for the rest.'
          : `For scores ${rounded(probes[off]!.scores)}, answer ${probes[off]!.shown} and rate ${probes[off]!.rate}, expected ${rounded(exact(probes[off]!.scores, probes[off]!.shown, probes[off]!.rate))}. Got ${rounded(got[off]!)}.`,
    },
    {
      name: 'Changes nothing once the model is sure',
      passed: sure && raises,
      detail: sure ? 'No error left, so no step.' : 'With p already 1, the scores should stay.',
    },
    {
      name: 'Ends up giving the answer shown',
      passed: final >= 0.9,
      detail: `After ${STEPS} steps it gives that answer ${Math.round(final * 100)}% of the time.`,
    },
  ]
}

export const sftLab = defineLab({
  entry: 'sftStep',
  helpers: { softmax },
  ask,
  schema: answersSchema,
  judge,
})
