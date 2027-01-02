import Dexie, { type EntityTable } from 'dexie'
import { parseProject, type Project } from '../engine/project.ts'
import { progressSchema, type Progress } from '../engine/stars.ts'
import { createProject, scenarioIds, type ScenarioId } from '../scenarios/index.ts'
import { useDesignStore } from './designStore.ts'

interface SavedProject {
  id: string
  project: unknown
}

interface SavedLab {
  id: string
  code: unknown
}

interface SavedDsa {
  id: string
  design: unknown
}

interface SavedComponent {
  name: string
  design: unknown
}

interface SavedProgress {
  id: string
  progress: unknown
}

const db = new Dexie('system-sim') as Dexie & {
  projects: EntityTable<SavedProject, 'id'>
  labs: EntityTable<SavedLab, 'id'>
  progress: EntityTable<SavedProgress, 'id'>
  dsa: EntityTable<SavedDsa, 'id'>
  components: EntityTable<SavedComponent, 'name'>
}
db.version(1).stores({ projects: 'id' })
db.version(2).stores({ labs: 'id' })
db.version(3).stores({ progress: 'id' })
db.version(4).stores({ dsa: 'id' })
db.version(5).stores({ components: 'name' })

/** The canvases saved as components. Each still has to be checked. */
export const readComponents = async (): Promise<unknown[]> =>
  (await db.components.toArray()).map((saved) => saved.design)

export const saveComponent = (name: string, design: unknown) => db.components.put({ name, design })

export const deleteComponent = (name: string) => db.components.delete(name)

/** A design of the DSA canvas, as saved. It still has to be checked. */
export async function readDsa(id: string): Promise<unknown> {
  return (await db.dsa.get(id))?.design
}

export const saveDsa = (id: string, design: unknown) => db.dsa.put({ id, design })

/** The code last typed in a lab, if any. */
export async function readLab(id: string): Promise<string | null> {
  const saved = await db.labs.get(id)
  return typeof saved?.code === 'string' ? saved.code : null
}

export const saveLab = (id: string, code: string) => db.labs.put({ id, code })

/** The stars of each challenge. A record that can't be read is left out. */
export async function readProgress(): Promise<Record<string, Progress>> {
  const saved = await db.progress.toArray()
  return Object.fromEntries(
    saved.flatMap(({ id, progress }) => {
      const result = progressSchema.safeParse(progress)
      return result.success ? [[id, result.data]] : []
    }),
  )
}

export const saveProgress = (id: string, progress: Progress) => db.progress.put({ id, progress })

const STORAGE_OFF =
  "Autosave is off because this browser won't store data. Use Export to keep your design."

async function loadSaved(id: string): Promise<{ project: Project | null; notice: string | null }> {
  const saved = await db.projects.get(id)
  if (!saved) return { project: null, notice: null }

  const result = parseProject(saved.project)
  if (result.ok) return { project: result.project, notice: null }

  // Keep what we couldn't read: the next save would otherwise replace it.
  await db.projects.put({ id: `${id}:unreadable`, project: saved.project })
  return { project: null, notice: "Your saved design couldn't be read, so this is a new one." }
}

/** Puts the saved designs, or new ones, into the store, showing the one asked for. */
export async function restoreDesign(shown: ScenarioId) {
  const { load, park, notify } = useDesignStore.getState()
  try {
    const notices: string[] = []
    for (const id of scenarioIds) {
      const { project, notice } = await loadSaved(id)
      if (notice) notices.push(notice)
      if (id === shown) load(project ?? createProject(id))
      else park(project ?? createProject(id))
    }
    notify(notices[0] ?? null)
    useDesignStore.setState({ saveState: 'saved' })
  } catch {
    useDesignStore.getState().open(shown)
    useDesignStore.setState({ saveState: 'off', notice: STORAGE_OFF })
  }
}

/** Saves every later change, but not each frame of a drag. Returns a stop function. */
export function autosave(): () => void {
  let latest = useDesignStore.getState().project
  return useDesignStore.subscribe(({ project, beforeMove, saveState }) => {
    if (saveState === 'off' || beforeMove || project === latest) return
    latest = project
    useDesignStore.setState({ saveState: 'saving' })
    db.projects.put({ id: project.scenarioId, project }).then(
      () => {
        if (latest === project) useDesignStore.setState({ saveState: 'saved' })
      },
      () => useDesignStore.setState({ saveState: 'off', notice: STORAGE_OFF }),
    )
  })
}
