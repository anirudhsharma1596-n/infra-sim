// The DPO lesson in Python.
export const pythonStarter = `# One step of direct preference optimisation (DPO).
# A person preferred the chosen answer to the rejected one. The loss is
#   −ln σ(β × (margin − reference_margin))
# where margin is scores[chosen] − scores[rejected], reference_margin is the
# same for the reference model (the one you started from) and σ is sigmoid(x).
# Going down its gradient raises the chosen score, and lowers the rejected
# score, by rate × β × (1 − σ(...)). Return the new scores.
def dpo_step(scores, reference, chosen, rejected, rate, beta):
    return scores
`

export const pythonSolution = `def dpo_step(scores, reference, chosen, rejected, rate, beta):
    margin = scores[chosen] - scores[rejected]
    before = reference[chosen] - reference[rejected]
    push = rate * beta * (1 - sigmoid(beta * (margin - before)))
    result = list(scores)
    result[chosen] += push
    result[rejected] -= push
    return result
`
