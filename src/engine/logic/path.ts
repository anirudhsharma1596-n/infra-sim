import type { Call, RequestRun } from './types.ts'

/** "users → gateway → app → [cache get (miss), db get]" */
export function describePath(call: Call): string {
  const notes: string[] = []
  if (call.type === 'cache' && call.op === 'get') notes.push(call.status === 200 ? 'hit' : 'miss')
  else if (call.type !== 'users' && call.status >= 400) notes.push(String(call.status))
  if (call.memory.some((lookup) => lookup.hit)) notes.push('memory hit')

  const name = call.op ? `${call.component} ${call.op}` : call.component
  const self = notes.length ? `${name} (${notes.join(', ')})` : name

  const next = call.calls.map(describePath)
  if (next.length === 0) return self
  return `${self} → ${next.length === 1 ? next[0] : `[${next.join(', ')}]`}`
}

/** "5 answered 201, 15 answered 409", for requests sent together. */
export function describeAnswers(runs: RequestRun[]): string {
  const counts = new Map<number | undefined, number>()
  for (const { response } of runs) {
    counts.set(response?.status, (counts.get(response?.status) ?? 0) + 1)
  }
  return [...counts]
    .sort(([a = 0], [b = 0]) => a - b)
    .map(([status, count]) => `${count} ${status ? `answered ${status}` : 'got no answer'}`)
    .join(', ')
}

const times = (count: number) => (count === 1 ? '1 time' : `${count} times`)

/** What one check said to one run of its loop, in order. */
function said(verdicts: boolean[]) {
  const noes = verdicts.filter((pass) => !pass).length
  if (noes === 0) return 'said yes the first time'
  return verdicts.at(-1)
    ? `said no ${times(noes)}, then yes`
    : `said no ${times(noes)} and never passed it`
}

/** How each check judged: "ai2 said no 2 times, then yes." */
export function describeChecks(trace: Call): string[] {
  const lines = new Set<string>()
  const visit = (call: Call) => {
    const verdicts = new Map<string, boolean[]>()
    for (const next of call.calls) {
      if (next.verdict !== undefined) {
        verdicts.set(next.component, [...(verdicts.get(next.component) ?? []), next.verdict])
      }
      visit(next)
    }
    for (const [check, list] of verdicts) lines.add(`${check} ${said(list)}.`)
  }
  visit(trace)
  return [...lines]
}

/** How the steps of each loop that failed got on: "pdf failed 2 times, then worked." */
export function describeTries(trace: Call): string[] {
  const lines = new Set<string>()
  const visit = (call: Call) => {
    if (call.type === 'agent-loop') {
      const own = new Map<string, Call[]>()
      for (const next of call.calls) {
        // A person's no is not a failure of the box.
        if (next.approval === 'no') continue
        own.set(next.component, [...(own.get(next.component) ?? []), next])
      }
      for (const [box, made] of own) {
        const late = made.filter((next) => next.timedOut).length
        const failed = made.filter((next) => next.status >= 500 || next.status === 429).length
        if (failed === 0) continue
        const how = late === failed ? 'ran out of time' : 'failed'
        const worked = made.at(-1)!.status < 300 ? ', then worked' : ''
        lines.add(`${box} ${how} ${times(failed)}${worked}.`)
      }
    }
    call.calls.forEach(visit)
  }
  visit(trace)
  return [...lines]
}

/** What a person said when asked about a step. */
export function describeApprovals(trace: Call): string[] {
  const lines = new Set<string>()
  const visit = (call: Call) => {
    if (call.approval) {
      const said = call.approval === 'yes' ? 'said yes' : 'said no, so it didn’t run'
      lines.add(`A person was asked before ${call.component} ran, and ${said}.`)
    }
    call.calls.forEach(visit)
  }
  visit(trace)
  return [...lines]
}

/**
 * Why a model used the tools it did, a line for each model that chose them by
 * their words: "ai picked pdf (matched “make”, “pdf”)." `handoffs` names the
 * boxes that are handed the user, each with the loop that hands it over.
 */
export function describeChoices(
  trace: Call,
  handoffs: ReadonlyMap<string, string> = new Map(),
): string[] {
  const picks = new Map<string, string[]>()
  const visit = (call: Call, caller?: Call) => {
    if (call.choice) {
      const { tool, words } = call.choice
      const said = picks.get(call.component) ?? []
      const matched = words.map((word) => `“${word}”`).join(', ')
      const over = tool && handoffs.get(tool) === caller?.component ? ' and handed over to it' : ''
      picks.set(call.component, tool ? [...said, `${tool} (matched ${matched})${over}`] : said)
    }
    call.calls.forEach((next) => visit(next, call))
  }
  visit(trace)
  return [...picks].map(([model, said]) =>
    said.length
      ? `${model} picked ${said.join(', then ')}.`
      : `${model} used no tool: no word of the question is in a tool’s name or description.`,
  )
}
