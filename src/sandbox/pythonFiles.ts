/// <reference types="vite/client" />
// MicroPython, fetched by the app so it can be handed to the sandbox, which has
// no network of its own. Only loaded once someone runs Python.
import source from '@micropython/micropython-webassembly-pyscript/micropython.mjs?raw'
import wasmUrl from '@micropython/micropython-webassembly-pyscript/micropython.wasm?url'

export interface PythonFiles {
  source: string
  wasm: ArrayBuffer
}

let loading: Promise<PythonFiles> | null = null

export function pythonFiles(): Promise<PythonFiles> {
  loading ??= fetch(wasmUrl)
    .then(async (response) => {
      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`)
      return { source, wasm: await response.arrayBuffer() }
    })
    .catch((error: unknown) => {
      // Try again next time.
      loading = null
      throw error
    })
  return loading
}
