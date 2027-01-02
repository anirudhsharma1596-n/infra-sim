import type { ComponentDef } from './types.ts'

export const algorithm: ComponentDef = {
  type: 'algorithm',
  idPrefix: 'algo',
  label: 'DSA component',
  name: { aws: 'In your own servers', azure: 'In your own servers' },
  help: 'Your algorithm from the DSA canvas. The list you send goes into Input, and what reaches Output comes back as the answer. It is not a box you run: it is code inside the server that calls it. It has no price of its own, but the load test counts the steps it takes, which keep that server busy: a slow algorithm needs more servers.',
  runtime: 'built-in',
  calls: [],
}
