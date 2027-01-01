// The direct preference optimisation lesson: learn which of two answers people
// liked better, without leaving the starting model far behind.
import { z } from 'zod'
import {
  asScores,
  close,
  rounded,
  scoresSchema,
  sigmoid,
  softmax,
  START_SCORES,
} from './model.ts'
import { defineLab, type LabFunction, type LabTest } from './types.ts'

export const STEPS = 60
export const RATE = 0.5
export const BETA = 1
/** [chosen, rejected]: which of two answers a person preferred. */
export const preferences: [number, number][] = [
  [0, 1],
  [0, 2],
  [3, 2],
]

interface Probe {
  scores: number[]
  reference: number[]
  chosen: number
  rejected: number
  rate: number
  beta: number
}

const zero = [0, 0, 0, 0]
const probes: Probe[] = [
  { scores: zero, reference: zero, chosen: 0, rejected: 1, rate: 1, beta: 1 },
  { scores: [1, 2, 0, -1], reference: [0.5, 1.5, 0, 0], chosen: 1, rejected: 0, rate: 0.4, beta: 2 },
  // Already well past what it was.
  { scores: [12, 0, 0, 0], reference: zero, chosen: 0, rejected: 1, rate: 1, beta: 1 },
]

/** One step of gradient descent on −log σ(β × (margin now − margin before)). */
export function exact({ scores, reference, chosen, rejected, rate, beta }: Probe): number[] {
  const margin = scores[chosen]! - scores[rejected]!
  const before = reference[chosen]! - reference[rejected]!
  const push = rate * beta * (1 - sigmoid(beta * (margin - before)))
  return scores.map((score, i) =>
    i === chosen ? score + push : i === rejected ? score - push : score,
  )
}

const answersSchema = z.object({
  path: z.array(scoresSchema).length(STEPS + 1),
  probes: z.array(scoresSchema).length(probes.length),
})
export type DpoAnswers = z.infer<typeof answersSchema>

function ask(load: () => LabFunction): DpoAnswers {
  const step = load()
  const take = ({ scores, reference, chosen, rejected, rate, beta }: Probe) =>
    asScores(step([...scores], [...reference], chosen, rejected, rate, beta), 'dpoStep')

  const path = [START_SCORES]
  for (let i = 0; i < STEPS; i++) {
    const [chosen, rejected] = preferences[i % preferences.length]!
    const now = { scores: path.at(-1)!, reference: START_SCORES, chosen, rejected }
    path.push(take({ ...now, rate: RATE, beta: BETA }))
  }
  return { path, probes: probes.map(take) }
}

function judge({ path, probes: got }: DpoAnswers): LabTest[] {
  const moved = probes.slice(0, 2).map((probe, i) => ({
    probe,
    up: got[i]![probe.chosen]! - probe.scores[probe.chosen]!,
    down: probe.scores[probe.rejected]! - got[i]![probe.rejected]!,
    others: got[i]!.filter((_, j) => j !== probe.chosen && j !== probe.rejected),
    before: probe.scores.filter((_, j) => j !== probe.chosen && j !== probe.rejected),
  }))
  const apart = moved.every(({ up, down }) => up > 0 && Math.abs(up - down) <= 1e-9)
  const alone = moved.every(({ others, before }) => close(others, before))
  const off = probes.findIndex((probe, i) => !close(got[i]!, exact(probe)))
  const learned = got[2]!.every((score, i) => Math.abs(score - probes[2]!.scores[i]!) < 0.001)
  const p = softmax(path.at(-1)!)
  const prefers = preferences.every(([chosen, rejected]) => p[chosen]! > 2 * p[rejected]!)

  return [
    {
      name: 'Moves the chosen answer up and the rejected one down',
      passed: apart,
      detail: apart ? 'By the same amount.' : 'One should go up by what the other goes down.',
    },
    {
      name: 'Leaves the other scores alone',
      passed: alone && apart,
      detail: 'A comparison says nothing about the answers not in it.',
    },
    {
      name: 'Takes the DPO step',
      passed: off < 0,
      detail:
        off < 0
          ? 'push = rate × β × (1 − σ(β × (margin − reference margin))).'
          : `For scores ${rounded(probes[off]!.scores)}, reference ${rounded(probes[off]!.reference)}, chosen ${probes[off]!.chosen}, rejected ${probes[off]!.rejected}, rate ${probes[off]!.rate} and β ${probes[off]!.beta}, expected ${rounded(exact(probes[off]!))}. Got ${rounded(got[off]!)}.`,
    },
    {
      name: 'Pushes less once the preference is learned',
      passed: learned && apart,
      detail: 'Far past the reference margin, the step should be almost nothing.',
    },
    {
      name: 'Ends up preferring what people preferred',
      passed: prefers,
      detail: `After ${STEPS} steps: ${p.map((value) => `${Math.round(value * 100)}%`).join(', ')}. Each chosen answer should be over twice as likely as the one it beat.`,
    },
  ]
}

export const dpoLab = defineLab({
  entry: 'dpoStep',
  helpers: { sigmoid, softmax },
  ask,
  schema: answersSchema,
  judge,
})
