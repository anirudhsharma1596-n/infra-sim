import { fileURLToPath } from 'node:url'
import { build, type Plugin, type Rolldown } from 'vite'

const NAME = 'virtual:sandbox-runner'
const RESOLVED = `\0${NAME}`

/**
 * Bundles the sandbox worker into one script and hands it to the app as text.
 * The sealed iframe has no network, so it can't load files for itself.
 */
export function sandboxRunner(): Plugin {
  const entry = fileURLToPath(new URL('../src/sandbox/worker.ts', import.meta.url))

  return {
    name: 'sandbox-runner',
    resolveId: (id) => (id === NAME ? RESOLVED : undefined),
    async load(id) {
      if (id !== RESOLVED) return
      const result = await build({
        configFile: false,
        logLevel: 'warn',
        publicDir: false,
        build: { write: false, lib: { entry, formats: ['iife'], name: 'SandboxRunner' } },
      })
      const [bundle] = result as Rolldown.RolldownOutput[]
      const chunk = bundle!.output[0]
      // Rebuild when any file inside the worker changes.
      for (const file of chunk.moduleIds) this.addWatchFile(file)
      return `export default ${JSON.stringify(chunk.code)}`
    },
  }
}
