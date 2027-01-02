// Starts a sealed iframe, runs a job in a worker inside it, and throws the whole
// thing away afterwards.
import runner from 'virtual:sandbox-runner'
import type { DsaJob, DsaResult } from '../dsa/engine/types.ts'
import type { LabId } from '../engine/labs/index.ts'
import type { LabJob, LabResult } from '../engine/labs/types.ts'
import type { PolicyResult, ProfileJob, RequestProfile } from '../engine/load/types.ts'
import type { LogicJob, RequestRun } from '../engine/logic/types.ts'
import { messageSchema } from './messages.ts'
import type { PythonFiles } from './pythonFiles.ts'

/**
 * How long code may go without getting anywhere. MicroPython, starting afresh for
 * each run, is several times slower than the browser's own JavaScript.
 */
export const timeLimitMs = (language?: 'python') => (language === 'python' ? 10_000 : 3000)
/** A load profile or a lab runs the code many times, so it has longer overall. */
const longLimitMs = (language?: 'python') => (language === 'python' ? 60_000 : 20_000)
const START_TIMEOUT_MS = 10_000

/** No network at all. blob: is how the worker itself is loaded. */
const POLICY =
  "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:; connect-src 'none'"

const PAGE = `<!doctype html>
<meta http-equiv="Content-Security-Policy" content="${POLICY}">
<script>
addEventListener('message', function start(event) {
  if (event.source !== parent) return
  removeEventListener('message', start)
  var source = new Blob([event.data.runner], { type: 'text/javascript' })
  var worker = new Worker(URL.createObjectURL(source))
  worker.onmessage = function (e) { parent.postMessage(e.data, '*') }
  worker.onerror = function (e) {
    parent.postMessage({ type: 'crashed', message: String(e.message) }, '*')
  }
  worker.postMessage(event.data.job)
})
parent.postMessage({ type: 'ready' }, '*')
</script>`

export type SandboxResult =
  | { kind: 'done'; runs: RequestRun[] }
  | { kind: 'profiled'; profiles: RequestProfile[]; policies?: PolicyResult }
  | { kind: 'labbed'; result: LabResult }
  | { kind: 'dsa'; result: DsaResult }
  /** Code ran too long. test and component say where it was, if it got that far. */
  | { kind: 'timeout'; test?: number; component?: string }
  | { kind: 'crashed'; message: string }

type Job = LogicJob | ProfileJob | LabJob<LabId> | DsaJob

export async function runInSandbox(job: Job): Promise<SandboxResult> {
  if (job.language !== 'python') return run(job)
  // Fetched before the clock starts, so a slow download isn't taken for slow code.
  try {
    const { pythonFiles } = await import('./pythonFiles.ts')
    return await run({ ...job, python: await pythonFiles() })
  } catch (error) {
    return { kind: 'crashed', message: `Python didn't load. ${String(error)}` }
  }
}

function run(job: Job & { python?: PythonFiles }): Promise<SandboxResult> {
  // Long jobs are many short steps, each with its own time limit.
  const long = job.kind !== 'tests'
  return new Promise((resolve) => {
    const frame = document.createElement('iframe')
    // Scripts only. Without allow-same-origin the frame can't reach our storage.
    frame.setAttribute('sandbox', 'allow-scripts')
    frame.hidden = true
    frame.srcdoc = PAGE

    let where: { test?: number; component?: string } = {}
    let timer = window.setTimeout(
      () => finish({ kind: 'crashed', message: "The sandbox didn't start." }),
      START_TIMEOUT_MS,
    )

    let limit = 0
    const startTimer = () => {
      window.clearTimeout(timer)
      const ms = timeLimitMs(job.language)
      timer = window.setTimeout(() => finish({ kind: 'timeout', ...where }), ms)
    }

    function finish(result: SandboxResult) {
      window.clearTimeout(timer)
      window.clearTimeout(limit)
      window.removeEventListener('message', onMessage)
      // Removing the frame also stops its worker, even in an endless loop.
      frame.remove()
      resolve(result)
    }

    function onMessage(event: MessageEvent) {
      if (event.source !== frame.contentWindow) return
      const parsed = messageSchema.safeParse(event.data)
      if (!parsed.success) {
        return finish({ kind: 'crashed', message: 'The sandbox sent something unreadable.' })
      }
      const message = parsed.data

      if (message.type === 'ready') {
        startTimer()
        if (long) {
          const ms = longLimitMs(job.language)
          limit = window.setTimeout(() => finish({ kind: 'timeout', ...where }), ms)
        }
        // The frame's origin is opaque, so '*' is the only target it can have.
        frame.contentWindow!.postMessage({ runner, job }, '*')
      } else if (message.type === 'enter') {
        where = { test: message.test, component: message.component }
        // A long job is stuck when it stops getting anywhere.
        if (long) startTimer()
      } else if (message.type === 'done') {
        finish({ kind: 'done', runs: message.runs })
      } else if (message.type === 'profiled') {
        finish({ kind: 'profiled', profiles: message.profiles, policies: message.policies })
      } else if (message.type === 'dsa') {
        const { steps, error, stopped, tests, cost } = message
        const result = { steps, error, stopped, ...(tests && { tests }), ...(cost && { cost }) }
        finish({ kind: 'dsa', result })
      } else if (message.type === 'labbed') {
        finish({ kind: 'labbed', result: { answers: message.answers, error: message.error } })
      } else {
        finish({ kind: 'crashed', message: message.message })
      }
    }

    window.addEventListener('message', onMessage)
    document.body.append(frame)
  })
}
