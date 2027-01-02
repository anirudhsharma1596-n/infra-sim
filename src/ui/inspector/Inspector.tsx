import { IconBox, IconCode, IconHelpCircle, IconTarget, IconTrash } from '@tabler/icons-react'
import { useRef, useState } from 'react'
import { components } from '../../catalog/index.ts'
import { isDatabase } from '../../catalog/types.ts'
import { hasOwnPolicy } from '../../catalog/settings.ts'
import { setupOf } from '../../catalog/setup.ts'
import { displayName } from '../../engine/design.ts'
import type { ProjectEdge, ProjectNode } from '../../engine/project.ts'
import { scenarioOf } from '../../scenarios/index.ts'
import { edgeId, useDesignStore } from '../../store/designStore.ts'
import { useDockStore } from '../../store/dockStore.ts'
import { useLayoutStore } from '../../store/layoutStore.ts'
import { useLoadStore } from '../../store/loadStore.ts'
import { usePanelStore } from '../../store/panelStore.ts'
import { button, danger, primary } from '../buttons.ts'
import { Review } from '../dock/Review.tsx'
import { Resizer } from '../Resizer.tsx'
import { describeSize } from '../describeSize.ts'
import { count } from '../format.ts'
import { Tab } from '../Tab.tsx'
import { useLoadTick } from '../useLoadTick.ts'
import { pythonMessage } from '../codeNames.ts'
import { Algorithm } from './Algorithm.tsx'
import { LiveActions } from './LiveActions.tsx'
import { InLoop, Loop } from './Loop.tsx'
import { Settings } from './Settings.tsx'
import { Stars } from './Stars.tsx'
import { AgentNaming, Tool } from './Tool.tsx'

const heading = 'text-xs font-semibold tracking-wide text-muted uppercase'

/** How far the panel can be dragged, in pixels. */
const NARROWEST = 240
const WIDEST = 560

export function Inspector() {
  const nodes = useDesignStore((state) => state.project.nodes)
  const selected = useDesignStore((state) => state.selectedNodes)
  const node = selected.length === 1 ? nodes.find((other) => other.id === selected[0]) : undefined
  const panel = usePanelStore((state) => state.panel)
  const show = usePanelStore((state) => state.show)
  const shown = panel === 'box' && !node ? 'goals' : panel
  const aside = useRef<HTMLElement>(null)
  const width = useLayoutStore((state) => state.panelWidth)

  return (
    <aside
      ref={aside}
      aria-label="Details"
      // Kept within its limits if the window gets smaller.
      style={width ? { width: `clamp(${NARROWEST}px, ${width}px, min(${WIDEST}px, 45vw))` } : {}}
      className="relative flex w-60 shrink-0 flex-col border-l border-line bg-surface text-sm lg:w-80"
    >
      <Resizer
        edge="left"
        label="Width of the right panel"
        panel={aside}
        min={NARROWEST}
        max={() => Math.max(NARROWEST, Math.min(WIDEST, window.innerWidth * 0.45))}
        onResize={(panelWidth) => useLayoutStore.getState().resize({ panelWidth })}
      />
      <div className="flex items-end gap-0.5 border-b border-line px-1.5 pt-1">
        <Tab
          tone="goals"
          icon={<IconTarget size={16} />}
          selected={shown === 'goals'}
          onClick={() => show('goals')}
        >
          Goals
        </Tab>
        <Tab
          tone="help"
          icon={<IconHelpCircle size={16} />}
          selected={shown === 'help'}
          onClick={() => show('help')}
        >
          Help
        </Tab>
        {node && (
          <Tab
            tone="box"
            icon={<IconBox size={16} />}
            selected={shown === 'box'}
            onClick={() => show('box')}
          >
            {displayName(node)}
          </Tab>
        )}
      </div>
      {/* One scrolling area for each, so one tab doesn't keep another's place. */}
      <div
        // By its place in the list, which stays when a box's id is changed.
        key={shown === 'box' ? nodes.indexOf(node!) : shown}
        className="relative flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3"
      >
        <Review at="details" />
        {shown === 'goals' && <Goals />}
        {shown === 'help' && <Help />}
        {shown === 'box' && <NodeDetails node={node!} />}
      </div>
    </aside>
  )
}

/** Text with the parts in `backticks` set as code. */
function WithCode({ text }: { text: string }) {
  return text.split('`').map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part))
}

/** What the challenge asks for, and how the design did. */
function Goals() {
  const project = useDesignStore((state) => state.project)
  const { title, brief, requestNotes } = scenarioOf(project)
  const blank = project.scenarioId === 'blank'

  return (
    <>
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-semibold">{title}</h2>
        <p>{brief}</p>
      </div>
      <Stars />
      <section className="flex flex-col gap-1">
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
      </section>
    </>
  )
}

/** How to use the canvas, and how stars are judged. */
function Help() {
  const judged = useDesignStore((state) => scenarioOf(state.project).budgetUsd !== undefined)

  return (
    <>
      <section className="flex flex-col gap-1">
        <h3 className={heading}>How to build</h3>
        <ul className="flex list-disc flex-col gap-2 pl-4 text-muted">
          <li>Click a component on the left, or drag it onto the canvas.</li>
          <li>An arrow means “calls”. Drag from a dot on one component onto another.</li>
          <li>You can also select a component and use “Connect to”.</li>
          <li>Select something and press Backspace to delete it.</li>
          <li>Double-click a box marked “your code” to write its code.</li>
          <li>Drag the edge of a panel to make it bigger or smaller.</li>
        </ul>
      </section>
      {judged && (
        <section className="flex flex-col gap-1">
          <h3 className={heading}>How stars are judged</h3>
          <ul className="flex list-disc flex-col gap-2 pl-4 text-muted">
            <li>Press “Check my stars” at the top. Each star needs the one before it.</li>
            <li>The problem’s own traffic is used, not the Load tab’s.</li>
            <li>
              Settings that aren’t design choices, such as data sizes, count as the problem starts
              them.
            </li>
            <li>The solution opens after your first check.</li>
          </ul>
        </section>
      )}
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
  // A loop's steps are listed as steps, not as connections.
  const loop = node.type === 'agent-loop'
  /** These are named in their own section, with their id. */
  const agent = loop || node.type === 'agent'
  const loops = new Set(
    project.nodes.flatMap((other) => (other.type === 'agent-loop' ? [other.id] : [])),
  )
  const canCall = !loop && (calls === 'any' || calls.length > 0)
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
        {node.type !== 'tool' && !agent && (
          <p className="text-muted">
            Id in code: <code className="text-ink">{node.id}</code>
          </p>
        )}
      </div>
      <p>{help}</p>
      <InLoop node={node} />
      {loop && <Loop node={node} />}
      {agent && <AgentNaming node={node} />}
      {node.type === 'tool' && <Tool node={node} />}
      {node.algorithm && <Algorithm id={node.id} algorithm={node.algorithm} />}

      {(runtime === 'user-code' || node.algorithm || hasOwnPolicy(node)) && (
        <button
          type="button"
          className={`${button} self-start`}
          onClick={() => useDockStore.getState().openCode(node.id)}
        >
          <IconCode size={16} aria-hidden="true" className="text-tab-code" />
          {node.algorithm || loop ? 'See its code' : 'Edit its code'}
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

      {connects && !loop && (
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
          <button type="submit" className={primary} disabled={!target}>
            Connect
          </button>
        </form>
      )}
      {connects && (
        <Connections
          title="Called by"
          empty="Nothing yet."
          edges={project.edges.filter((edge) => edge.to === node.id && !loops.has(edge.from))}
          end="from"
        />
      )}

      {node.type !== 'users' && (
        <button type="button" className={`${danger} self-start`} onClick={() => remove([node.id], [])}>
          <IconTrash size={16} aria-hidden="true" />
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
      {load?.breaker && (
        <p>
          At second {second}: {load.breaker}, {count(load.arrivals)} calls/s sent to it,{' '}
          {count(load.rejected)} of them refused.
        </p>
      )}
      {load && !load.breaker && (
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
                  className={danger}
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
