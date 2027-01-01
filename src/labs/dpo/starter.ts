export const starter = `// One step of direct preference optimisation (DPO).
// A person preferred the chosen answer to the rejected one. The loss is
//   −ln σ(β × (margin − referenceMargin))
// where margin is scores[chosen] − scores[rejected], referenceMargin is the
// same for the reference model (the one you started from) and σ is sigmoid(x).
// Going down its gradient raises the chosen score, and lowers the rejected
// score, by rate × β × (1 − σ(...)). Return the new scores.
function dpoStep(scores, reference, chosen, rejected, rate, beta) {
  return scores
}
`
