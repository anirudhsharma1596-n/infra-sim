// Starts a sealed iframe, runs a job in a worker inside it, and throws the whole
// thing away afterwards.
import runner from 'virtual:sandbox-runner'
import type { ProfileJob, RequestProfile } from '../engine/load/types.ts'
import type { LogicJob, RequestRun } from '../engine/logic/types.ts'
import { messageSchema } from './messages.ts'

export const TIMEOUT_MS = 3000
/** A load profile runs the code hundreds of times, so it has longer overall. */
const PROFILE_LIMIT_MS = 20_000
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
  | { kind: 'profiled'; profiles: RequestProfile[] }
  /** Code ran too long. test and component say where it was, if it got that far. */
  | { kind: 'timeout'; test?: number; component?: string }
  | { kind: 'crashed'; message: string }

export function runInSandbox(job: LogicJob | ProfileJob): Promise<SandboxResult> {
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
      timer = window.setTimeout(() => finish({ kind: 'timeout', ...where }), TIMEOUT_MS)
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
        if (job.kind === 'profile') {
          limit = window.setTimeout(
            () => finish({ kind: 'timeout', ...where }),
            PROFILE_LIMIT_MS,
          )
        }
        // The frame's origin is opaque, so '*' is the only target it can have.
        frame.contentWindow!.postMessage({ runner, job }, '*')
      } else if (message.type === 'enter') {
        where = { test: message.test, component: message.component }
        // A profile is stuck when it stops getting anywhere.
        if (job.kind === 'profile') startTimer()
      } else if (message.type === 'done') {
        finish({ kind: 'done', runs: message.runs })
      } else if (message.type === 'profiled') {
        finish({ kind: 'profiled', profiles: message.profiles })
      } else {
        finish({ kind: 'crashed', message: message.message })
      }
    }

    window.addEventListener('message', onMessage)
    document.body.append(frame)
  })
}
