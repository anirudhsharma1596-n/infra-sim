import type { CodeError, RequestRun, ScenarioTest } from './types.ts'

export interface Verdict {
  passed: boolean
  reason: string | null
}

export function errorText({ component, line, message }: CodeError): string {
  // A wiring problem at Users already reads as a full sentence.
  if (component === 'users') return message
  return line === null ? `${component}: ${message}` : `${component}, line ${line}: ${message}`
}

export function judge(test: ScenarioTest, run: RequestRun): Verdict {
  const reason = run.error ? errorText(run.error) : test.check(run)
  return { passed: reason === null, reason }
}
