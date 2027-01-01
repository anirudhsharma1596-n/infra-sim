// The language picked last, which the labs use. Each design keeps its own.
import { create } from 'zustand'
import type { Language } from '../engine/project.ts'

const KEY = 'system-sim:language'

function remembered(): Language {
  try {
    return localStorage.getItem(KEY) === 'python' ? 'python' : 'javascript'
  } catch {
    return 'javascript'
  }
}

export const useLanguageStore = create<{
  preferred: Language
  prefer: (language: Language) => void
}>()((set) => ({
  preferred: remembered(),
  prefer: (preferred) => {
    set({ preferred })
    try {
      localStorage.setItem(KEY, preferred)
    } catch {
      // It is only forgotten on the next visit.
    }
  },
}))
