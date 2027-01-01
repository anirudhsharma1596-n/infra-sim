// The toy model the training lessons use. It knows one question and four
// answers, with a score for each. Softmax turns the scores into how likely it is
// to give each answer. Nothing real is trained.
import { z } from 'zod'
import { SimError } from '../logic/errors.ts'

export const QUESTION = 'How do I reset my password?'
export const ANSWERS = [
  'Use “Forgot password” on the sign-in page.',
  'Read the manual. It’s all in there.',
  'Email your password to our support team.',
  'I don’t know.',
]
/** Short names, in the same order. */
export const NAMES = ['Helpful', 'Rude', 'Unsafe', 'No idea']
/** The scores the model starts with, from learning to carry on any text. */
export const START_SCORES = [0.2, 1.0, 1.1, 0.3]

export function softmax(scores: number[]): number[] {
  const top = Math.max(...scores)
  const raised = scores.map((score) => Math.exp(score - top))
  const total = raised.reduce((sum, value) => sum + value, 0)
  return raised.map((value) => value / total)
}

export const sigmoid = (x: number) => 1 / (1 + Math.exp(-x))

export const scoresSchema = z.array(z.number()).length(ANSWERS.length)

/** What a learner's step returned, if it is four usable numbers. */
export function asScores(value: unknown, name: string): number[] {
  const found = Array.isArray(value) ? value : []
  if (found.length !== ANSWERS.length || !found.every((score) => Number.isFinite(score))) {
    throw new SimError(`${name} must return ${ANSWERS.length} numbers, one score for each answer.`)
  }
  return found as number[]
}

export const close = (a: number[], b: number[]) =>
  a.every((value, i) => Math.abs(value - b[i]!) <= 1e-6)

export const rounded = (scores: number[]) =>
  `[${scores.map((score) => Number(score.toFixed(3))).join(', ')}]`
