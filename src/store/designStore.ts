import { create } from 'zustand'
import type { ComponentType } from '../catalog/types.ts'
import type { DsaComponent } from '../dsa/engine/types.ts'
import * as design from '../engine/design.ts'
import type { Failure, Language, Project, ProjectEdge, ProjectRequest } from '../engine/project.ts'
import { createProject, type ScenarioId } from '../scenarios/index.ts'

const HISTORY_LIMIT = 100

export const edgeId = (edge: ProjectEdge) => `${edge.from}->${edge.to}`

export type SaveState = 'saved' | 'saving' | 'off'

interface Step {
  project: Project
  /** Restore it exactly. Otherwise the code typed since then is kept. */
  exact: boolean
}

/** A canvas that isn't showing, kept as it was left. */
interface Parked {
  project: Project
  past: Step[]
  future: Step[]
}

/**
 * Undoing a change on the canvas must not throw away code, traffic settings, the
 * failures set up or the requests written.
 */
function keepCode(restored: Project, current: Project): Project {
  const nodes = restored.nodes.map((node) => {
    const now = current.nodes.find((other) => other.id === node.id)
    if (!now) return node
    const copy = { ...node }
    delete copy.code
    delete copy.python
    delete copy.unreviewed
    // Another algorithm is other code: whether it was looked over goes with it.
    const asked = node.algorithm === now.algorithm ? now.unreviewed : node.unreviewed
    return {
      ...copy,
      ...(now.code !== undefined && { code: now.code }),
      ...(now.python !== undefined && { python: now.python }),
      ...(asked && { unreviewed: true }),
    }
  })
  const { language, traffic, failures, requests, records } = current
  return { ...restored, nodes, language, traffic, failures, requests, records }
}

interface DesignState {
  project: Project
  past: Step[]
  future: Step[]
  /** The design as it was when the current drag started. */
  beforeMove: Project | null
  selectedNodes: string[]
  selectedEdges: string[]
  /** Why the last action was refused, or a problem to tell the learner about. */
  notice: string | null
  saveState: SaveState

  /** The canvases not showing, by scenario id. */
  parked: Partial<Record<string, Parked>>

  /** Starts afresh with this design: nothing to undo. */
  load: (project: Project) => void
  /** Sets a design aside for its canvas, without showing it. */
  park: (project: Project) => void
  /** Shows another canvas, and keeps this one for later. */
  open: (scenarioId: ScenarioId) => void
  /** Swaps in another design, such as an import, as a step that can be undone. */
  replace: (project: Project) => void
  add: (
    type: ComponentType,
    at: design.Point,
    params?: Record<string, unknown>,
    algorithm?: DsaComponent,
  ) => void
  /** Puts another copy of an algorithm in a DSA component's box. */
  setAlgorithm: (id: string, algorithm: DsaComponent) => void
  connect: (from: string, to: string) => void
  remove: (nodeIds: string[], edges: ProjectEdge[]) => void
  move: (moves: ({ id: string } & design.Point)[], dragging: boolean) => void
  /** Changes a component's setting. */
  setParam: (id: string, key: string, value: unknown) => void
  /** Typing has its own undo in the editor, so this adds no step here. */
  setCode: (id: string, code: string) => void
  /** Which language's code runs. Not an undo step: both are kept. */
  setLanguage: (language: Language) => void
  /** The learner has agreed to run the imported code. */
  markReviewed: () => void
  /** The requests and starting records aren't undo steps: they are typed, like code. */
  setRequests: (requests: ProjectRequest[], mix?: Project['traffic']['mix']) => void
  setRecords: (records: string) => void
  /** Traffic settings and failures are not undo steps either. */
  setTraffic: (changes: Partial<Project['traffic']>) => void
  setFailures: (failures: Failure[]) => void
  undo: () => void
  redo: () => void
  selectOnly: (id: string) => void
  setSelected: (kind: 'node' | 'edge', id: string, selected: boolean) => void
  notify: (notice: string | null) => void
}

const nothingSelected = { selectedNodes: [], selectedEdges: [] }

export const useDesignStore = create<DesignState>()((set, get) => {
  /** Makes `next` the current design, remembering `before` for undo. */
  const commit = (next: Project, before = get().project, exact = false) => {
    if (next === before) return
    set({
      project: next,
      past: [...get().past, { project: before, exact }].slice(-HISTORY_LIMIT),
      future: [],
      beforeMove: null,
      notice: null,
    })
  }

  /** Drops what is selected but no longer there, or it would block the next pick. */
  const prune = () => {
    const { project, selectedNodes, selectedEdges } = get()
    set({
      selectedNodes: selectedNodes.filter((id) => project.nodes.some((node) => node.id === id)),
      selectedEdges: selectedEdges.filter((id) =>
        project.edges.some((edge) => edgeId(edge) === id),
      ),
    })
  }

  return {
    project: createProject('streaming'),
    past: [],
    future: [],
    beforeMove: null,
    ...nothingSelected,
    notice: null,
    saveState: 'saved',
    parked: {},

    load: (project) =>
      set({ project, past: [], future: [], beforeMove: null, ...nothingSelected, notice: null }),

    park: (project) =>
      set({ parked: { ...get().parked, [project.scenarioId]: { project, past: [], future: [] } } }),

    open: (scenarioId) => {
      const { project, past, future, parked } = get()
      if (project.scenarioId === scenarioId) return
      const next = parked[scenarioId] ?? {
        project: createProject(scenarioId),
        past: [],
        future: [],
      }
      set({
        ...next,
        parked: { ...parked, [project.scenarioId]: { project, past, future } },
        beforeMove: null,
        ...nothingSelected,
        notice: null,
      })
    },

    setRequests: (requests, mix) => {
      const { project } = get()
      const traffic = mix ? { ...project.traffic, mix } : project.traffic
      set({ project: { ...project, requests, traffic }, future: [] })
    },

    setRecords: (records) => set({ project: { ...get().project, records }, future: [] }),

    replace: (project) => {
      commit(project, get().project, true)
      set(nothingSelected)
    },

    setAlgorithm: (id, algorithm) => commit(design.setAlgorithm(get().project, id, algorithm)),

    add: (type, at, params, algorithm) => {
      const { project, id } = design.addNode(get().project, type, at, params, algorithm)
      commit(project)
      set({ selectedNodes: [id], selectedEdges: [] })
    },

    connect: (from, to) => {
      const result = design.connect(get().project, from, to)
      if (result.ok) commit(result.project)
      else set({ notice: result.reason })
    },

    remove: (nodeIds, edges) => {
      commit(design.removeElements(get().project, nodeIds, edges))
      prune()
    },

    move: (moves, dragging) => {
      const { project, beforeMove } = get()
      const next = design.moveNodes(project, moves)
      if (dragging) {
        set({ project: next, beforeMove: beforeMove ?? project })
        return
      }
      const before = beforeMove ?? project
      const moved = next.nodes.some(
        (node, i) => node.x !== before.nodes[i]?.x || node.y !== before.nodes[i]?.y,
      )
      set({ beforeMove: null })
      if (moved) commit(next, before)
      else set({ project: before })
    },

    setParam: (id, key, value) => commit(design.setParam(get().project, id, key, value)),

    setCode: (id, code) => {
      const { project } = get()
      const field = project.language === 'python' ? 'python' : 'code'
      const nodes = project.nodes.map((node) =>
        node.id === id ? { ...node, [field]: code } : node,
      )
      set({ project: { ...project, nodes }, future: [] })
    },

    setLanguage: (language) => {
      set({ project: { ...get().project, language }, future: [] })
    },

    setTraffic: (changes) => {
      const { project } = get()
      set({ project: { ...project, traffic: { ...project.traffic, ...changes } }, future: [] })
    },

    setFailures: (failures) => {
      set({ project: { ...get().project, failures }, future: [] })
    },

    markReviewed: () => {
      const { project } = get()
      const nodes = project.nodes.map((node) => {
        const copy = { ...node }
        delete copy.unreviewed
        return copy
      })
      set({ project: { ...project, nodes } })
    },

    undo: () => {
      const { past, future, project } = get()
      const step = past.at(-1)
      if (!step) return
      set({
        project: step.exact ? step.project : keepCode(step.project, project),
        past: past.slice(0, -1),
        future: [{ project, exact: step.exact }, ...future],
        beforeMove: null,
        notice: null,
      })
      prune()
    },

    redo: () => {
      const { past, future, project } = get()
      const [step, ...rest] = future
      if (!step) return
      set({
        project: step.exact ? step.project : keepCode(step.project, project),
        past: [...past, { project, exact: step.exact }],
        future: rest,
        beforeMove: null,
        notice: null,
      })
      prune()
    },

    selectOnly: (id) => set({ selectedNodes: [id], selectedEdges: [] }),

    setSelected: (kind, id, selected) => {
      const key = kind === 'node' ? 'selectedNodes' : 'selectedEdges'
      const others = get()[key].filter((other) => other !== id)
      set({ [key]: selected ? [...others, id] : others })
    },

    notify: (notice) => set({ notice }),
  }
})
