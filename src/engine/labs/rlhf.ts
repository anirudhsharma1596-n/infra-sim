// The reinforcement learning from human feedback lesson: first turn people's
// comparisons into a reward for each answer, then chase that reward without
// straying far from the starting model.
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

export const STEPS = 400
export const RATE = 1
/** Every how many steps the chart keeps a point. */
export const EVERY = 8
/** How strongly each run is held to the starting model. */
export const BETAS = [0.3, 1, 5]

/** Ten people were shown each pair. [answer, other, how many chose the first]. */
export const comparisons: [number, number, number][] = [
  [0, 1, 9],
  [0, 2, 9],
  [0, 3, 8],
  [3, 1, 6],
  [3, 2, 8],
  [1, 2, 7],
]
const PEOPLE = 10

/**
 * The reward model: a number for each answer, fitted so that the chance one
 * beats another is σ(its reward − the other's). This is the Bradley-Terry model.
 */
export function fitRewards(): number[] {
  const rewards = [0, 0, 0, 0]
  for (let step = 0; step < 2000; step++) {
    const slope = [0, 0, 0, 0]
    for (const [a, b, wins] of comparisons) {
      const error = wins - PEOPLE * sigmoid(rewards[a]! - rewards[b]!)
      slope[a]! += error
      slope[b]! -= error
    }
    slope.forEach((value, i) => (rewards[i]! += 0.02 * value))
  }
  return rewards
}
export const rewards = fitRewards()

interface Probe {
  scores: number[]
  reference: number[]
  rewards: number[]
  rate: number
  beta: number
}

const zero = [0, 0, 0, 0]
const probes: Probe[] = [
  { scores: zero, reference: zero, rewards: [2, 0, -2, 0], rate: 1, beta: 1 },
  { scores: [1, 0, -1, 0.5], reference: [0, 1, 0, 0], rewards: [1, 2, 0, -1], rate: 0.5, beta: 2 },
]

/** One step up the gradient of expected reward − β × KL(model ‖ reference). */
export function exact({ scores, reference, rewards, rate, beta }: Probe): number[] {
  const p = softmax(scores)
  const q = softmax(reference)
  const value = rewards.map((reward, i) => reward - beta * Math.log(p[i]! / q[i]!))
  const mean = value.reduce((sum, v, i) => sum + p[i]! * v, 0)
  return scores.map((score, i) => score + rate * p[i]! * (value[i]! - mean))
}

/** Where training should end: the reference, tilted towards the reward. */
export const best = (beta: number) => {
  const q = softmax(START_SCORES)
  return softmax(q.map((chance, i) => Math.log(chance) + rewards[i]! / beta))
}

const answersSchema = z.object({
  /** One run for each β: the scores every 8 steps. */
  paths: z.array(z.array(scoresSchema).length(STEPS / EVERY + 1)).length(BETAS.length),
  probes: z.array(scoresSchema).length(probes.length),
})
export type RlhfAnswers = z.infer<typeof answersSchema>

function ask(load: () => LabFunction, onStep: (step: number) => void): RlhfAnswers {
  const step = load()
  const take = ({ scores, reference, rewards, rate, beta }: Probe) =>
    asScores(step([...scores], [...reference], [...rewards], rate, beta), 'rlhfStep')

  const paths = BETAS.map((beta, run) => {
    let scores = START_SCORES
    const path = [scores]
    for (let i = 1; i <= STEPS; i++) {
      scores = take({ scores, reference: START_SCORES, rewards, rate: RATE, beta })
      if (i % EVERY === 0) path.push(scores)
    }
    onStep(run)
    return path
  })
  return { paths, probes: probes.map(take) }
}

const percentages = (p: number[]) => p.map((value) => `${Math.round(value * 100)}%`).join(', ')
const distance = (a: number[], b: number[]) =>
  a.reduce((sum, value, i) => sum + Math.abs(value - b[i]!), 0) / 2

function judge({ paths, probes: got }: RlhfAnswers): LabTest[] {
  const [plain] = got
  const follows = plain![0]! > 0 && plain![2]! < 0
  const off = probes.findIndex((probe, i) => !close(got[i]!, exact(probe)))
  const finals = paths.map((path) => softmax(path.at(-1)!))
  const unsettled = BETAS.findIndex((beta, i) => distance(finals[i]!, best(beta)) > 0.02)
  const start = softmax(START_SCORES)
  const held = distance(finals.at(-1)!, start) < distance(finals[0]!, start)

  return [
    {
      name: 'Raises answers with more reward, lowers those with less',
      passed: follows,
      detail: follows
        ? 'The rewarded answer went up and the penalised one down.'
        : 'With all answers equally likely, reward 2 should go up and reward −2 down.',
    },
    {
      name: 'Takes the policy gradient step, with the KL penalty',
      passed: off < 0,
      detail:
        off < 0
          ? 'score + rate × p × (value − average value), where value = reward − β × ln(p / reference p).'
          : `For scores ${rounded(probes[off]!.scores)}, reference ${rounded(probes[off]!.reference)}, rewards ${rounded(probes[off]!.rewards)}, rate ${probes[off]!.rate} and β ${probes[off]!.beta}, expected ${rounded(exact(probes[off]!))}. Got ${rounded(got[off]!)}.`,
    },
    {
      name: 'Settles where reward and the reference balance',
      passed: unsettled < 0,
      detail:
        unsettled < 0
          ? `With β = ${BETAS.join(', ')} it ends where theory says.`
          : `With β = ${BETAS[unsettled]} it ended at ${percentages(finals[unsettled]!)}. Expected ${percentages(best(BETAS[unsettled]!))}.`,
    },
    {
      name: 'A stronger penalty keeps it nearer the starting model',
      passed: held,
      detail: `β = ${BETAS[0]} gives ${percentages(finals[0]!)}; β = ${BETAS.at(-1)} gives ${percentages(finals.at(-1)!)}; it started at ${percentages(start)}.`,
    },
  ]
}

export const rlhfLab = defineLab({
  entry: 'rlhfStep',
  helpers: { softmax },
  ask,
  schema: answersSchema,
  judge,
})
