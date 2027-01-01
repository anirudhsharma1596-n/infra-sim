export const solution = `function rlhfStep(scores, reference, rewards, rate, beta) {
  const p = softmax(scores)
  const referenceP = softmax(reference)
  const value = rewards.map((reward, i) => reward - beta * Math.log(p[i] / referenceP[i]))
  const average = value.reduce((sum, v, i) => sum + p[i] * v, 0)
  return scores.map((score, i) => score + rate * p[i] * (value[i] - average))
}
`
