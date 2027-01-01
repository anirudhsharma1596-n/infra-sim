export const solution = `function sftStep(scores, shown, rate) {
  const p = softmax(scores)
  return scores.map((score, i) => score - rate * (p[i] - (i === shown ? 1 : 0)))
}
`
