// Runs inside the sandbox: a worker with no network and no access to the app.
// vite.config bundles this file and everything it imports into one script.
import { checkDsa } from '../dsa/engine/check.ts'
import { costs } from '../dsa/engine/cost.ts'
import { runDsa, type DsaHost } from '../dsa/engine/run.ts'
import type { DsaJob } from '../dsa/engine/types.ts'
import { labs, type LabId } from '../engine/labs/index.ts'
import { runLab, type LabJob } from '../engine/labs/types.ts'
import { tryPolicies } from '../engine/load/policy.ts'
import { runProfile } from '../engine/load/profile.ts'
import type { ProfileJob } from '../engine/load/types.ts'
import { VirtualClock } from '../engine/logic/clock.ts'
import { runLogic } from '../engine/logic/run.ts'
import type { LogicHost, LogicJob } from '../engine/logic/types.ts'
import { createRng } from '../engine/rng.ts'
import { lineOf, loadBlock, loadHandler, loadLab } from './compile.ts'
import type { SandboxMessage } from './messages.ts'
import { createPython, pythonName, type MicroPython } from './python.ts'
import type { PythonFiles } from './pythonFiles.ts'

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

/** Starts MicroPython from the files the app handed over. */
async function startPython({ source, wasm }: PythonFiles, seed: number) {
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))
  const runtime = (await import(/* @vite-ignore */ url)) as {
    loadMicroPython: (options: object) => Promise<MicroPython>
  }
  // It asks for its .wasm file, and this worker has no network, so hand it over.
  const network = self.fetch
  self.fetch = async () => new Response(wasm, { headers: { 'Content-Type': 'application/wasm' } })
  try {
    const mp = await runtime.loadMicroPython({
      url: 'micropython.wasm',
      heapsize: 16 * 1024 * 1024,
    })
    return createPython(mp, seed)
  } finally {
    self.fetch = network
  }
}

type Job = (LogicJob | ProfileJob | LabJob<LabId> | DsaJob) & { python?: PythonFiles }

self.onmessage = async (event: MessageEvent<Job>) => {
  const job = event.data
  const clock = new VirtualClock()
  // The same design and seed must give the same result.
  Math.random = createRng(job.seed)
  Date.now = () => START + clock.now

  try {
    const python =
      job.language === 'python' ? await startPython(job.python!, job.seed) : undefined
    const load = python?.loadLab ?? loadLab
    const host: LogicHost = {
      clock,
      nextTurn,
      load: python?.loadHandler ?? loadHandler,
      loadBlock,
      lineOf,
      onEnter: (test, component) => report({ type: 'enter', test, component }),
    }

    if (job.kind === 'dsa') {
      const blocks: DsaHost = {
        load: loadBlock,
        lineOf,
        onEnter: (component) => report({ type: 'enter', test: 0, component }),
      }
      const nothing = { steps: [], error: null, stopped: false }
      // Measuring runs the code thousands of times, so it reports once a size.
      const size = () => report({ type: 'enter', test: 0, component: job.design.blocks[0]!.id })
      const result = job.measure
        ? {
            ...nothing,
            cost: costs(job.design, { load: loadBlock, lineOf }, undefined, job.seed, size),
          }
        : job.test
          ? { ...nothing, tests: checkDsa(job.design, blocks) }
          : runDsa(job.design, blocks)
      report({ type: 'dsa', ...result })
    } else if (job.kind === 'lab') {
      const lab = labs[job.lab]
      const result = runLab(lab, job.code, {
        load,
        lineOf: (error) => lineOf(error, 'lab'),
        onStep: (test) => report({ type: 'enter', test, component: lab.entry }),
      })
      // The labs name the function the JavaScript way.
      if (python && result.error) {
        const { message } = result.error
        result.error.message = message.replaceAll(lab.entry, pythonName(lab.entry))
      }
      report({ type: 'labbed', ...result })
    } else if (job.kind === 'profile') {
      const profiles = await runProfile(job, host)
      const policies =
        job.policies &&
        tryPolicies(job, profiles, {
          load,
          lineOf: (error) => lineOf(error, 'lab'),
          onStep: (test) =>
            report({ type: 'enter', test, component: job.policies!.caches[test]!.id }),
        })
      if (python) {
        for (const error of policies?.errors ?? []) {
          error.message = error.message.replaceAll('createCache', pythonName('createCache'))
        }
      }
      report({ type: 'profiled', profiles, ...(policies && { policies }) })
    } else {
      report({ type: 'done', runs: await runLogic(job, host) })
    }
  } catch (error) {
    report({ type: 'crashed', message: String(error) })
  }
}
