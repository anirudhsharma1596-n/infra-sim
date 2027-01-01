// Runs inside the sandbox: a worker with no network and no access to the app.
// vite.config bundles this file and everything it imports into one script.
import { runShards, type ShardJob } from '../engine/labs/hashing.ts'
import { runProfile } from '../engine/load/profile.ts'
import type { ProfileJob } from '../engine/load/types.ts'
import { VirtualClock } from '../engine/logic/clock.ts'
import { runLogic } from '../engine/logic/run.ts'
import type { LogicHost, LogicJob } from '../engine/logic/types.ts'
import { createRng } from '../engine/rng.ts'
import { lineOf, loadHandler, loadShardFor } from './compile.ts'
import type { SandboxMessage } from './messages.ts'

/** Where the simulated clock starts, so Date.now() repeats from run to run. */
const START = Date.UTC(2027, 0, 1)

// Taken before any learner code runs, so it can't be swapped out.
const post = self.postMessage.bind(self)
const report = (message: SandboxMessage) => post(message)

const channel = new MessageChannel()
const nextTurn = () =>
  new Promise<void>((resolve) => {
    channel.port1.onmessage = () => resolve()
    channel.port2.postMessage(null)
  })

self.onmessage = async (event: MessageEvent<LogicJob | ProfileJob | ShardJob>) => {
  const job = event.data
  const clock = new VirtualClock()
  // The same design and seed must give the same result.
  Math.random = createRng(job.seed)
  Date.now = () => START + clock.now

  const host: LogicHost = {
    clock,
    nextTurn,
    load: loadHandler,
    lineOf,
    onEnter: (test, component) => report({ type: 'enter', test, component }),
  }

  try {
    if (job.kind === 'shards') {
      const result = runShards(job, {
        load: loadShardFor,
        lineOf: (error) => lineOf(error, 'lab'),
        onRun: (test) => report({ type: 'enter', test, component: 'shardFor' }),
      })
      report({ type: 'sharded', ...result })
    } else if (job.kind === 'profile') {
      report({ type: 'profiled', profiles: await runProfile(job, host) })
    } else {
      report({ type: 'done', runs: await runLogic(job, host) })
    }
  } catch (error) {
    report({ type: 'crashed', message: String(error) })
  }
}
