import { parseProject, type ParseResult, type Project } from '../engine/project.ts'
import { isScenarioId } from '../scenarios/index.ts'

const MAX_BYTES = 1_000_000

export function exportProject(project: Project) {
  const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `system-sim-${project.scenarioId}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url))
}

export async function readProjectFile(file: File): Promise<ParseResult> {
  if (file.size > MAX_BYTES) return { ok: false, reason: 'That file is too big to be a project.' }

  let data: unknown
  try {
    data = JSON.parse(await file.text())
  } catch {
    return { ok: false, reason: "That file isn't valid JSON." }
  }

  const result = parseProject(data)
  if (result.ok && !isScenarioId(result.project.scenarioId)) {
    return { ok: false, reason: "That project is for a scenario this app doesn't have." }
  }
  return result.ok ? { ok: true, project: distrustCode(result.project) } : result
}

/** Code from a file is someone else's, whatever the file says about it. */
function distrustCode(project: Project): Project {
  const nodes = project.nodes.map((node) => {
    const copy = { ...node }
    delete copy.unreviewed
    const hasCode = [copy.code, copy.python, copy.algorithm].some((code) => code !== undefined)
    return hasCode ? { ...copy, unreviewed: true } : copy
  })
  return { ...project, nodes }
}
