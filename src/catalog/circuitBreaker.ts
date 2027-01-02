import type { ComponentDef } from './types.ts'

export const circuitBreaker: ComponentDef = {
  type: 'circuit-breaker',
  idPrefix: 'breaker',
  label: 'Circuit breaker',
  name: { aws: 'In your own servers', azure: 'In your own servers' },
  help: "Stops calling something that keeps failing. Draw it between your server and what might fail, and have the code send to it instead: send('breaker', …). When too many calls fail it opens: it answers 503 at once and calls nothing. After a while it tries a few, and closes again if they work. It is not a box you run: it is code inside the server that calls.",
  runtime: 'forward',
  calls: 'any',
}
