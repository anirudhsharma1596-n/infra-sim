// The supervised fine tuning lesson in Python.
export const pythonStarter = `# One step of supervised fine tuning.
# scores holds one number for each answer. softmax(scores) turns them into
# the chance of each. shown is the answer a person wrote as the example.
# Return new scores that make the shown answer more likely, by going down the
# gradient of the cross-entropy loss, −ln p[shown]:
#   the gradient for a score is p − 1 for the shown answer, and p for the others.
def sft_step(scores, shown, rate):
    p = softmax(scores)
    return scores
`

export const pythonSolution = `def sft_step(scores, shown, rate):
    p = softmax(scores)
    return [score - rate * (p[i] - (1 if i == shown else 0)) for i, score in enumerate(scores)]
`
