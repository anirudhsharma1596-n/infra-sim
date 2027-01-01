/// <reference types="vite/client" />
// Turns the learner's Python into the same functions compile.ts makes from
// JavaScript, so the engine can't tell them apart. This evaluates the code, so
// the app only ever calls it inside the sandbox worker.
import { hash } from '../engine/hash.ts'
import type { LabFunction } from '../engine/labs/types.ts'
import { describeError, SimError } from '../engine/logic/errors.ts'
import type { Handle, Memory, Send } from '../engine/logic/types.ts'
import prelude from './prelude.py?raw'

/** The parts of MicroPython used here. */
export interface MicroPython {
  runPython: (code: string) => unknown
  globals: { get: (name: string) => unknown }
  registerJsModule: (name: string, module: object) => void
}

export interface PythonRuntime {
  loadHandler: (id: string, code: string) => Handle
  loadLab: (code: string, entry: string, helpers: Record<string, unknown>) => LabFunction
}

/** What a function is called in Python: createTopK is create_top_k. */
export const pythonName = (name: string) =>
  name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)

/** An error as prelude.py describes it. */
interface Report {
  type: string
  message: string
  line: number | null
}

type Step =
  | { done: unknown }
  | { error: Report }
  | { send: [string, unknown] }
  | { all: number[] }

type Started = { done: unknown } | { error: Report } | { task: number }

function errorFrom({ type, message, line }: Report, inLab = false): Error {
  // A lab shows only the message, so the kind of error has to be part of it.
  const ours = type === 'SimError'
  const text = inLab && !ours ? `${type}: ${message}` : message
  const error = ours ? new SimError(text) : new Error(text)
  if (!ours && !inLab) error.name = type
  return Object.assign(error, line === null ? {} : { simLine: line })
}

function reportOf(thrown: unknown): Report {
  const { name, message, simLine } = thrown as Error & { simLine?: number }
  return {
    type: thrown instanceof SimError ? 'SimError' : name,
    message,
    line: simLine ?? null,
  }
}

const isText = (value: unknown) => typeof value === 'string'

/** Sets up one MicroPython. It can be done once for each. */
export function createPython(mp: MicroPython, seed: number): PythonRuntime {
  const memories: Memory[] = []
  mp.registerJsModule('simjs', {
    hash: (text: string) => hash(text) | 0,
    memoryGet: (number: number, key: string) => {
      const found = memories[number]!.get(key)
      return found === undefined ? '' : JSON.stringify(found)
    },
    memorySet: (number: number, key: string, value: string) =>
      memories[number]!.set(key, JSON.parse(value)),
    memoryDelete: (number: number, key: string) => memories[number]!.delete(key),
  })
  mp.runPython(prelude)
  mp.runPython(`random.seed(${Math.trunc(seed)})`)

  const python = <Result>(name: string) =>
    mp.globals.get(name) as (...args: unknown[]) => Result
  const load = python<unknown>('_load')
  const start = python<string>('_start')
  const step = python<string>('_step')
  const call = python<string>('_call')
  const callText = python<string>('_call_text')
  const create = python<number | string>('_create')
  const look = python<string>('_look')
  const method = python<string>('_method')
  const methodText = python<string>('_method_text')
  const fill = python<void>('_fill')

  /** The function the code defines. */
  function find(id: string, code: string, entry: string, helpers: string[], inLab: boolean) {
    const found = load(id, code, entry, helpers.join(' '))
    if (typeof found === 'string') throw errorFrom(JSON.parse(found) as Report, inLab)
    return found
  }

  /** Carries a handler from one thing it waits for to the next. */
  async function drive(task: number, send: Send): Promise<unknown> {
    let reply = ''
    for (;;) {
      const next = JSON.parse(step(task, reply)) as Step
      if ('done' in next) return next.done
      if ('error' in next) throw errorFrom(next.error)
      if ('all' in next) {
        try {
          const results = await Promise.all(next.all.map((each) => drive(each, send)))
          reply = JSON.stringify({ results })
        } catch (thrown) {
          reply = JSON.stringify({ error: reportOf(thrown) })
        }
      } else {
        const [to, message] = next.send
        try {
          reply = JSON.stringify({ response: await send(to, message) })
        } catch (thrown) {
          reply = JSON.stringify({ error: describeError(thrown) })
        }
      }
    }
  }

  function decode(answer: string): unknown {
    const value = answer.slice(1)
    if (answer[0] === 's') return value
    if (answer[0] === 'j') return JSON.parse(value) as unknown
    if (answer[0] === 'e') throw errorFrom(JSON.parse(value) as Report, true)
    return undefined
  }

  /** A Python object, or dict of functions, as something JavaScript can use. */
  function objectOf(number: number) {
    /** Looked up once, since a lab may call one many thousands of times. */
    const methods = new Map<string, LabFunction>()
    return new Proxy(
      {},
      {
        get: (_, name) => {
          // Nothing with a then is a value to JavaScript, so there is never one.
          if (typeof name !== 'string' || name === 'then') return undefined
          const known = methods.get(name)
          if (known) return known
          const found = look(number, name)
          if (found === 'm') {
            const call: LabFunction = (...args) =>
              decode(
                args.every(isText)
                  ? methodText(number, name, ...args)
                  : method(number, name, JSON.stringify(args)),
              )
            methods.set(name, call)
            return call
          }
          const value = decode(found)
          // The Bloom filter lab clears the bits, which has to reach Python.
          if (Array.isArray(value)) {
            Object.defineProperty(value, 'fill', {
              value: (item: unknown) => {
                fill(number, name, JSON.stringify(item))
                return value
              },
            })
          }
          return value
        },
      },
    )
  }

  return {
    loadHandler: (id, code) => {
      const handler = find(id, code, 'handle', [], false)
      return async (request, send, memory) => {
        const number = memories.push(memory) - 1
        const first = JSON.parse(start(handler, JSON.stringify(request), number)) as Started
        if ('done' in first) return first.done
        if ('error' in first) throw errorFrom(first.error)
        return drive(first.task, send)
      }
    },

    loadLab: (code, entry, helpers) => {
      const found = find('lab', code, pythonName(entry), Object.keys(helpers), true)
      // The createSomething labs get an object back; the others get data.
      if (entry.startsWith('create')) {
        return (...args) => {
          const made = create(found, JSON.stringify(args))
          return typeof made === 'string' ? decode(made) : objectOf(made)
        }
      }
      return (...args) =>
        decode(
          args.every(isText) ? callText(found, ...args) : call(found, JSON.stringify(args)),
        )
    },
  }
}
