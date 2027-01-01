export const solution = `function dpoStep(scores, reference, chosen, rejected, rate, beta) {
  const margin = scores[chosen] - scores[rejected]
  const before = reference[chosen] - reference[rejected]
  const push = rate * beta * (1 - sigmoid(beta * (margin - before)))
  const next = [...scores]
  next[chosen] += push
  next[rejected] -= push
  return next
}
`
