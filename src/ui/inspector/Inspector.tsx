import { useState } from 'react'
import { components } from '../../catalog/index.ts'
import { isDatabase } from '../../catalog/types.ts'
import { hasOwnPolicy } from '../../catalog/settings.ts'
import { setupOf } from '../../catalog/setup.ts'
import { displayName } from '../../engine/design.ts'
import type { ProjectEdge, ProjectNode } from '../../engine/project.ts'
import { scenarioOf } from '../../scenarios/index.ts'
import { edgeId, useDesignStore } from '../../store/designStore.ts'
import { useDockStore } from '../../store/dockStore.ts'
import { useLoadStore } from '../../store/loadStore.ts'
import { Review } from '../dock/Review.tsx'
import { describeSize } from '../describeSize.ts'
import { count } from '../format.ts'
import { useLoadTick } from '../useLoadTick.ts'
import { pythonMessage } from '../codeNames.ts'
import { LiveActions } from './LiveActions.tsx'
import { Settings } from './Settings.tsx'
import { Stars } from './Stars.tsx'

const button =
  'cursor-pointer rounded-md border border-line px-2.5 py-1 hover:bg-page disabled:cursor-default disabled:opacity-40'
const heading = 'text-xs font-semibold tracking-wide text-muted uppercase'

export function Inspector() {
  const nodes = useDesignStore((state) => state.project.nodes)
  const selected = useDesignStore((state) => state.selectedNodes)
  const node = selected.length === 1 ? nodes.find((other) => other.id === selected[0]) : undefined

  return (
    <aside
      aria-label="Details"
      className="flex w-56 shrink-0 flex-col gap-4 overflow-y-auto border-l border-line bg-surface p-3 text-sm lg:w-72"
    >
      {/* Here too, so it stays while the code it asks about is read. */}
      {node && <Review at="details" />}
      {node ? <NodeDetails key={node.id} node={node} /> : <Brief />}
    </aside>
  )
}

/** Text with the parts in `backticks` set as code. */
function WithCode({ text }: { text: string }) {
  return text.split('`').map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part))
}

function Brief() {
  const project = useDesignStore((state) => state.project)
  const { title, brief, requestNotes } = scenarioOf(project)
  const blank = project.scenarioId === 'blank'

  return (
    <>
      <h2 className="text-base font-semibold">{title}</h2>
      <p>{brief}</p>
      <Stars />
      <h3 className={heading}>Requests</h3>
      {blank ? (
        <p className="text-muted">
          Write them on the Requests tab: what is sent, how often and how fast the answer must be.
        </p>
      ) : (
        <ul className="flex list-disc flex-col gap-1 pl-4 text-muted">
          {requestNotes?.map((note) => (
            <li key={note}>
              <WithCode text={note} />
            </li>
          ))}
        </ul>
      )}
      <h3 className={heading}>How to build</h3>
      <ul className="flex list-disc flex-col gap-2 pl-4 text-muted">
        <li>Click a component on the left, or drag it onto the canvas.</li>
        <li>An arrow means “calls”. Drag from a dot on one component onto another.</li>
        <li>You can also select a component and use “Connect to”.</li>
        <li>Select something and press Backspace to delete it.</li>
      </ul>
    </>
  )
}

function NodeDetails({ node }: { node: ProjectNode }) {
  const project = useDesignStore((state) => state.project)
  const [target, setTarget] = useState('')
  const { connect, remove } = useDesignStore.getState()

  const { calls, help, name, messages, runtime } = components[node.type]
  // Every database holds the same records.
  const note = scenarioOf(project).notes[isDatabase(node.type) ? 'database' : node.type]
  const canCall = calls === 'any' || calls.length > 0
  const connects = runtime !== 'setting'
  const others = project.nodes.filter(
    (other) =>
      other.id !== node.id && other.type !== 'users' && other.type !== 'virtual-network',
  )

  return (
    <>
      <div>
        <h2 className="text-base font-semibold">{displayName(node)}</h2>
        {node.type !== 'users' && <p className="text-muted">{name[project.provider]}</p>}
        <p className="text-muted">
          Id in code: <code className="text-ink">{node.id}</code>
        </p>
      </div>
      <p>{help}</p>

      {(runtime === 'user-code' || hasOwnPolicy(node)) && (
        <button
          type="button"
          className={`${button} self-start`}
          onClick={() => useDockStore.getState().openCode(node.id)}
        >
          Edit its code
        </button>
      )}
      <LoadNumbers node={node} />
      <LiveActions node={node} />
      <Settings node={node} />

      {messages && (
        <section className="flex flex-col gap-1">
          <h3 className={heading}>Messages it understands</h3>
          {messages.map((message) => (
            <code key={message} className="text-xs">
              send('{node.id}', {project.language === 'python' ? pythonMessage(message) : message})
            </code>
          ))}
          {note && <p className="text-muted">{note}</p>}
        </section>
      )}

      {connects && (
        <Connections
          title="Calls"
          empty={canCall ? 'Nothing yet.' : 'It only answers requests.'}
          edges={project.edges.filter((edge) => edge.from === node.id)}
          end="to"
        />
      )}
      {canCall && (
        <form
          className="flex flex-col items-start gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            connect(node.id, target)
            setTarget('')
          }}
        >
          <label className="flex w-full flex-col gap-1">
            Connect to
            <select
              value={target}
              onChange={(event) => setTarget(event.target.value)}
              className="rounded-md border border-line bg-surface p-1"
            >
              <option value="">Choose…</option>
              {others.map((other) => (
                <option key={other.id} value={other.id}>
                  {displayName(other)} ({other.id})
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className={button} disabled={!target}>
            Connect
          </button>
        </form>
      )}
      {connects && (
        <Connections
          title="Called by"
          empty="Nothing yet."
          edges={project.edges.filter((edge) => edge.to === node.id)}
          end="from"
        />
      )}

      {node.type !== 'users' && (
        <button type="button" className={`${button} self-start`} onClick={() => remove([node.id], [])}>
          Delete component
        </button>
      )}
    </>
  )
}

/** How big the load test takes a component to be, and what it found. */
function LoadNumbers({ node }: { node: ProjectNode }) {
  const project = useDesignStore((state) => state.project)
  const tick = useLoadTick()
  const second = useLoadStore((state) => state.second)
  const { model } = setupOf(project, node)
  if (!model) return null
  const load = tick?.nodes[node.id]

  return (
    <section className="flex flex-col gap-1">
      <h3 className={heading}>Load test</h3>
      {load && (
        <p>
          At second {second}: {count(load.arrivals)} requests/s arriving,{' '}
          {Math.round(load.utilisation * 100)}% busy, {count(load.queue)} waiting,{' '}
          {count(load.rejected)} {(load.up ?? 0) < (load.of ?? 0) ? 'not answered' : 'turned away'}{' '}
          each second.
          {load.up !== undefined && ` ${load.up} of ${load.of} servers running.`}
          {load.down && ' Nothing here can answer.'}
        </p>
      )}
      <p className="text-muted">Size in the model: {describeSize(node.type, model)}</p>
    </section>
  )
}

interface ConnectionsProps {
  title: string
  empty: string
  edges: ProjectEdge[]
  /** Which end of each connection is the other component. */
  end: 'from' | 'to'
}

function Connections({ title, empty, edges, end }: ConnectionsProps) {
  const nodes = useDesignStore((state) => state.project.nodes)

  return (
    <section className="flex flex-col gap-1">
      <h3 className={heading}>{title}</h3>
      {edges.length === 0 ? (
        <p className="text-muted">{empty}</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {edges.map((edge) => {
            const other = nodes.find((node) => node.id === edge[end])
            const label = other ? displayName(other) : edge[end]
            return (
              <li key={edgeId(edge)} className="flex items-center justify-between gap-2">
                <span>{label}</span>
                <button
                  type="button"
                  className={button}
                  aria-label={`Remove connection ${end} ${label}`}
                  onClick={() => useDesignStore.getState().remove([], [edge])}
                >
                  Remove
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
