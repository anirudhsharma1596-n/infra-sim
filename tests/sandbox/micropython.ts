// MicroPython as the tests run it: in Node, reading its own file from disk.
import type { MicroPython } from '../../src/sandbox/python.ts'

export async function loadPythonForTests(): Promise<MicroPython> {
  // @ts-expect-error The package comes without types.
  const runtime = await import('@micropython/micropython-webassembly-pyscript/micropython.mjs')
  return (await runtime.loadMicroPython({ heapsize: 16 * 1024 * 1024 })) as MicroPython
}
