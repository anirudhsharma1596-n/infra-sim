import { useReactFlow } from '@xyflow/react'
import { useEffect, useRef } from 'react'
import { settings } from '../../catalog/settings.ts'
import { displayName } from '../../engine/design.ts'
import type { Project, ProjectNode } from '../../engine/project.ts'
import { solutions } from '../../scenarios/solutions.ts'
import { useDesignStore } from '../../store/designStore.ts'
import { FIT } from '../canvas/fit.ts'
import { button } from '../dock/styles.ts'

const heading = 'text-xs font-semibold tracking-wide text-muted uppercase'

/** The settings the answer changes, in the words of the settings panel. */
function changed(node: ProjectNode): string[] {
  return settings[node.type].flatMap((param) => {
    const value = node.params.aws[param.key]
    if (value === undefined) return []
    if (param.kind === 'toggle') return [`${param.label}: ${value ? 'on' : 'off'}`]
    if (param.kind === 'choice') {
      const option = param.options.find((other) => other.value === value)
      return [`${param.label}: ${option?.label ?? String(value)}`]
    }
    return [`${param.label}: ${String(value)}${param.unit ? ` ${param.unit}` : ''}`]
  })
}

function Design({ answer }: { answer: Project }) {
  return (
    <ul className="flex list-disc flex-col gap-1 pl-4">
      {answer.nodes.map((node) => {
        const calls = answer.edges.filter((edge) => edge.from === node.id).map((edge) => edge.to)
        const facts = changed(node)
        return (
          <li key={node.id}>
            <span className="font-medium">{displayName(node)}</span> <code>{node.id}</code>
            {calls.length > 0 && (
              <>
                {' '}
                calls <code>{calls.join(', ')}</code>
              </>
            )}
            {facts.length > 0 && <span className="block text-muted">{facts.join(' · ')}</span>}
          </li>
        )
      })}
    </ul>
  )
}

/** The worked answer of the canvas shown, to read or to load. */
export function Solution({ onClose }: { onClose: () => void }) {
  const project = useDesignStore((state) => state.project)
  const dialog = useRef<HTMLDialogElement>(null)
  const { fitView } = useReactFlow()
  const python = project.language === 'python'
  const answer = solutions[project.scenarioId]!()

  useEffect(() => {
    if (!dialog.current!.open) dialog.current!.showModal()
  }, [])

  function load() {
    const { replace, notify } = useDesignStore.getState()
    replace({ ...answer, ...(project.language && { language: project.language }) })
    notify('This is one way to solve it. Undo brings your design back.')
    onClose()
    requestAnimationFrame(() => void fitView(FIT))
  }

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="solution-title"
      className="m-auto max-h-[85dvh] w-[min(44rem,92vw)] rounded-lg border border-line bg-surface text-sm text-ink backdrop:bg-black/50"
    >
      <div className="flex flex-col items-start gap-3 p-4">
        <div className="flex w-full items-center justify-between gap-3">
          <h2 id="solution-title" className="text-base font-semibold">
            One way to solve it
          </h2>
          <button type="button" className={button} onClick={onClose}>
            Close
          </button>
        </div>
        <p className="text-muted">
          There are other good designs. Stars judge what yours does, not how close it is to this
          one.
        </p>
        <h3 className={heading}>Design</h3>
        <Design answer={answer} />
        <p className="text-muted">Settings not listed are left as they start.</p>
        <h3 className={heading}>Code ({python ? 'Python' : 'JavaScript'})</h3>
        {answer.nodes.map((node) => {
          const code = python ? node.python : node.code
          if (!code) return null
          return (
            <figure key={node.id} className="flex w-full min-w-0 flex-col gap-1">
              <figcaption>
                <code>{node.id}</code>
              </figcaption>
              <pre className="overflow-x-auto rounded-md border border-line bg-page p-2 text-xs">
                {code}
              </pre>
            </figure>
          )
        })}
        <button type="button" className={`${button} border-ink font-semibold`} onClick={load}>
          Load it onto the canvas
        </button>
        <p className="text-muted">Your own design comes back with Undo.</p>
      </div>
    </dialog>
  )
}
