// The RLHF lesson in Python.
export const pythonStarter = `# One step of reinforcement learning from human feedback.
# rewards holds the reward model's number for each answer. Make the average
# reward higher, without moving far from the reference model. Each answer is
# worth
#   value = reward − β × ln(p / reference_p)
# and the gradient step for its score is
#   score + rate × p × (value − average value),  averaged by p
# p is softmax(scores), reference_p is softmax(reference). Return the new scores.
def rlhf_step(scores, reference, rewards, rate, beta):
    p = softmax(scores)
    reference_p = softmax(reference)
    return scores
`

export const pythonSolution = `import math


def rlhf_step(scores, reference, rewards, rate, beta):
    p = softmax(scores)
    reference_p = softmax(reference)
    value = [reward - beta * math.log(p[i] / reference_p[i]) for i, reward in enumerate(rewards)]
    average = sum(p[i] * v for i, v in enumerate(value))
    return [score + rate * p[i] * (value[i] - average) for i, score in enumerate(scores)]
`
