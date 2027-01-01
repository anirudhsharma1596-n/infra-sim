export const starter = `// One step of reinforcement learning from human feedback.
// rewards holds the reward model's number for each answer. Make the average
// reward higher, without moving far from the reference model. Each answer is
// worth
//   value = reward − β × ln(p / referenceP)
// and the gradient step for its score is
//   score + rate × p × (value − average value),  averaged by p
// p is softmax(scores), referenceP is softmax(reference). Return the new scores.
function rlhfStep(scores, reference, rewards, rate, beta) {
  const p = softmax(scores)
  const referenceP = softmax(reference)
  return scores
}
`
