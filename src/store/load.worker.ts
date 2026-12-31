// The load maths, off the main thread so the app stays responsive. It runs no
// learner code: that already happened, in the sandbox.
import { runLoad } from '../engine/load/run.ts'
import type { LoadInput } from '../engine/load/types.ts'

self.onmessage = (event: MessageEvent<LoadInput>) => {
  self.postMessage(runLoad(event.data))
}
