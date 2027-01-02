import { create } from 'zustand'
import type { ComponentType } from '../catalog/types.ts'
import type { DsaComponent } from '../dsa/engine/types.ts'
import * as design from '../engine/design.ts'
import type { ToolInput } from '../engine/tools.ts'
import type { Failure, Language, Project, ProjectEdge, ProjectRequest } from '../engine/project.ts'
import { createProject, type ScenarioId } from '../scenarios/index.ts'

const HISTORY_LIMIT = 100

export const edgeId = (edge: ProjectEdge) => `${edge.from}->${edge.to}`

export type SaveState = 'saved' | 'saving' | 'off'

interface Step {
  project: Project
  /** Restore it exactly. Otherwise the code typed since then is kept. */
  exact: boolean
  /** The id this step changed, so that undo can change it back in that code. */
  renamed?: [from: string, to: string]
}

/** A canvas that isn't showing, kept as it was left. */
interface Parked {
  project: Project
  past: Step[]
  future: Step[]
}

/**
 * Undoing a change on the canvas must not throw away code, traffic settings, the
 * failures set up, the requests written or what a tool's model is told.
 */
function keepCode(restored: Project, current: Project): Project {
  const nodes = restored.nodes.map((node) => {
    const now = current.nodes.find((other) => other.id === node.id)
    if (!now) return node
    const copy = { ...node }
    delete copy.code
    delete copy.python
    delete copy.unreviewed
    delete copy.description
    delete copy.inputs
    // Another algorithm is other code: whether it was looked over goes with it.
    const asked = node.algorithm === now.algorithm ? now.unreviewed : node.unreviewed
    return {
      ...copy,
      ...(now.code !== undefined && { code: now.code }),
      ...(now.python !== undefined && { python: now.python }),
      ...(asked && { unreviewed: true }),
      ...(now.description !== undefined && { description: now.description }),
      ...(now.inputs && { inputs: now.inputs }),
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
  /** Drags an Agent Loop to another size. Null fits it to its boxes again. */
  resize: (id: string, size: { width: number; height: number } | null, dragging: boolean) => void
  /** Changes a component's setting. */
  setParam: (id: string, key: string, value: unknown) => void
  /** Makes a box the last step of an Agent Loop. */
  joinLoop: (id: string, loopId: string) => void
  /** Adds a new box as the last step of a loop. */
  addStep: (loopId: string, type: ComponentType) => void
  /** Takes a box out of its loop. */
  takeOut: (id: string) => void
  /** Changes when a step runs. With no number, the loop's model picks it. */
  setStep: (id: string, step: number | null) => void
  /** Whether an agent that is picked answers the user itself. */
  setHandoff: (id: string, on: boolean) => void
  /** What a loop does when a step fails, and whether a person is asked first. */
  setRules: (id: string, rules: design.Rules) => void
  /** Which box of a loop checks its answer, or none of them. */
  setCritic: (loopId: string, id: string | null) => void
  /** Adds a new LLM to a loop, as its check. */
  addCritic: (loopId: string) => void
  /** Names a tool. Its id goes with the name until it is given one of its own. */
  setName: (id: string, name: string) => void
  /** Why the id can't be used, or null once it is changed. */
  changeId: (id: string, wanted: string) => string | null
  /** What the model is told about a tool. Typed, like code, so not an undo step. */
  setToolDetails: (id: string, details: { description?: string; inputs?: ToolInput[] }) => void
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
  const commit = (
    next: Project,
    before = get().project,
    exact = false,
    renamed?: Step['renamed'],
  ) => {
    if (next === before) return
    set({
      project: next,
      past: [...get().past, { project: before, exact, renamed }].slice(-HISTORY_LIMIT),
      future: [],
      beforeMove: null,
      notice: null,
    })
  }

  /** Keeps a component selected when its id changes. */
  const follow = (from: string, to: string) =>
    set({ selectedNodes: get().selectedNodes.map((id) => (id === from ? to : id)) })

  /** A step that may have changed a component's id, from `id` to `to`. */
  const renaming = (next: Project, id: string, to: string) => {
    commit(next, get().project, false, id === to ? undefined : [id, to])
    follow(id, to)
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
      const before = get().project
      // A loop is big, so outside another loop it goes to the nearest room for it.
      const alone = type === 'agent-loop' && !design.loopAt(before, at)
      const spot = alone ? design.freePosition(before, at, type) : at
      const added = design.addNode(before, type, spot, params, algorithm)
      let next = added.project
      let notice: string | null = null
      const loop = next !== before ? design.loopAt(before, spot) : null
      if (loop) {
        const joined = design.joinLoop(next, added.id, loop)
        if (joined.ok) next = joined.project
        else {
          notice = joined.reason
          const outside = design.freePosition(before, spot, type)
          next = design.moveNodes(next, [{ id: added.id, ...outside }])
        }
      }
      commit(next)
      set({ selectedNodes: [added.id], selectedEdges: [], ...(notice && { notice }) })
    },

    joinLoop: (id, loopId) => {
      const joined = design.joinLoop(get().project, id, loopId)
      if (joined.ok) commit(joined.project)
      else set({ notice: joined.reason })
    },

    addStep: (loopId, type) => {
      const loop = get().project.nodes.find((node) => node.id === loopId)
      if (!loop) return
      const added = design.addNode(get().project, type, { x: loop.x, y: loop.y })
      const joined = design.joinLoop(added.project, added.id, loopId)
      if (joined.ok) commit(joined.project)
      else set({ notice: joined.reason })
    },

    takeOut: (id) => commit(design.takeOut(get().project, id)),

    setStep: (id, step) => commit(design.setStep(get().project, id, step)),

    setHandoff: (id, on) => commit(design.setHandoff(get().project, id, on)),

    setRules: (id, rules) => commit(design.setRules(get().project, id, rules)),

    setCritic: (loopId, id) => commit(design.setCritic(get().project, loopId, id)),

    addCritic: (loopId) => {
      const loop = get().project.nodes.find((node) => node.id === loopId)
      if (!loop) return
      const added = design.addNode(get().project, 'ai-model', { x: loop.x, y: loop.y })
      const joined = design.joinLoop(added.project, added.id, loopId)
      if (joined.ok) commit(design.setCritic(joined.project, loopId, added.id))
      else set({ notice: joined.reason })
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
      // What was dragged into an Agent Loop is a step of it now, and what left isn't.
      const settled = design.settleBoxes(next, before)
      const changed = settled.project.nodes.some((node, i) => {
        const was = before.nodes[i]
        return node.x !== was?.x || node.y !== was.y || node.loop !== was.loop
      })
      set({ beforeMove: null })
      if (changed) commit(settled.project, before)
      else set({ project: before })
      if (settled.notice) set({ notice: settled.notice })
    },

    resize: (id, size, dragging) => {
      const { project, beforeMove } = get()
      // Worked out from how it was when the drag began, so that nothing drifts.
      const before = beforeMove ?? project
      const next = design.resizeLoop(before, id, size)
      if (dragging) {
        set({ project: next, beforeMove: before })
        return
      }
      set({ project: before, beforeMove: null })
      commit(next, before)
    },

    setParam: (id, key, value) => commit(design.setParam(get().project, id, key, value)),

    setName: (id, name) => {
      const named = design.setName(get().project, id, name)
      renaming(named.project, id, named.id)
    },

    changeId: (id, wanted) => {
      const { project } = get()
      const problem = design.idProblem(project, id, wanted)
      if (!problem) renaming(design.changeId(project, id, wanted), id, wanted)
      return problem
    },

    setToolDetails: (id, details) => {
      set({ project: design.setToolDetails(get().project, id, details), future: [] })
    },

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
      const { exact, renamed } = step
      // The id is changed back first, so the code kept names the component again.
      const now = renamed ? design.renameNode(project, renamed[1], renamed[0]) : project
      set({
        project: exact ? step.project : keepCode(step.project, now),
        past: past.slice(0, -1),
        future: [{ project, exact, renamed }, ...future],
        beforeMove: null,
        notice: null,
      })
      if (renamed) follow(renamed[1], renamed[0])
      prune()
    },

    redo: () => {
      const { past, future, project } = get()
      const [step, ...rest] = future
      if (!step) return
      const { exact, renamed } = step
      const now = renamed ? design.renameNode(project, ...renamed) : project
      set({
        project: exact ? step.project : keepCode(step.project, now),
        past: [...past, { project, exact, renamed }],
        future: rest,
        beforeMove: null,
        notice: null,
      })
      if (renamed) follow(...renamed)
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
