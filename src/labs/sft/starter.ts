export const starter = `// One step of supervised fine tuning.
// scores holds one number for each answer. softmax(scores) turns them into
// the chance of each. shown is the answer a person wrote as the example.
// Return new scores that make the shown answer more likely, by going down the
// gradient of the cross-entropy loss, −ln p[shown]:
//   the gradient for a score is p − 1 for the shown answer, and p for the others.
function sftStep(scores, shown, rate) {
  const p = softmax(scores)
  return scores
}
`
