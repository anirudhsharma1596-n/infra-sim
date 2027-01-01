// Changes the language of the design on screen.
import { hasOwnPolicy } from '../catalog/settings.ts'
import type { Language } from '../engine/project.ts'
import { useDesignStore } from './designStore.ts'
import { labCode } from './labStore.ts'
import { useLanguageStore } from './languageStore.ts'

export async function chooseLanguage(language: Language) {
  useLanguageStore.getState().prefer(language)
  useDesignStore.getState().setLanguage(language)

  // A cache running your code takes it from the lab, in the language now used.
  const field = language === 'python' ? 'python' : 'code'
  const empty = useDesignStore
    .getState()
    .project.nodes.filter((node) => hasOwnPolicy(node) && node[field] === undefined)
  if (empty.length === 0) return
  const code = await labCode('cache-eviction', language)
  const { project, setCode } = useDesignStore.getState()
  if ((project.language ?? 'javascript') !== language) return
  for (const { id } of empty) {
    const node = project.nodes.find((other) => other.id === id)
    if (node && node[field] === undefined) setCode(id, code)
  }
}
