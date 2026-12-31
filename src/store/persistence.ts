import Dexie, { type EntityTable } from 'dexie'
import { parseProject, type Project } from '../engine/project.ts'
import { streaming } from '../scenarios/streaming/index.ts'
import { useDesignStore } from './designStore.ts'

interface SavedProject {
  id: string
  project: unknown
}

const db = new Dexie('system-sim') as Dexie & { projects: EntityTable<SavedProject, 'id'> }
db.version(1).stores({ projects: 'id' })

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

/** Puts the saved design, or a new one, into the store. */
export async function restoreDesign() {
  const { load, notify } = useDesignStore.getState()
  try {
    const { project, notice } = await loadSaved(streaming.id)
    load(project ?? streaming.createProject())
    notify(notice)
    useDesignStore.setState({ saveState: 'saved' })
  } catch {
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
