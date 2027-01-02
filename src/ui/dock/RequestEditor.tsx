// The blank canvas's requests: what is sent, what should come back and what the
// databases start with.
import { useReactFlow } from '@xyflow/react'
import { useState } from 'react'
import { displayName } from '../../engine/design.ts'
import { MAX_REQUESTS, REQUEST_NAME, type ProjectRequest } from '../../engine/project.ts'
import { approvalExample } from '../../scenarios/blank/approvalExample.ts'
import { exampleProject } from '../../scenarios/blank/example.ts'
import { criticExample } from '../../scenarios/blank/criticExample.ts'
import { dynamicExample } from '../../scenarios/blank/dynamicExample.ts'
import { loopExample } from '../../scenarios/blank/loopExample.ts'
import { supervisorExample } from '../../scenarios/blank/supervisorExample.ts'
import { parseBody, parseRecords } from '../../scenarios/blank/index.ts'
import { useDesignStore } from '../../store/designStore.ts'
import { FIT } from '../canvas/fit.ts'
import { NumberField } from '../NumberField.tsx'
import { button, danger, good } from '../buttons.ts'

const input = 'rounded-md border border-line bg-surface px-2 py-1 text-sm text-ink'
const labelled = 'flex flex-col gap-0.5 text-xs text-muted'
const heading = 'text-xs font-semibold tracking-wide text-muted uppercase'

const varies: Record<ProjectRequest['varies'], string> = {
  nothing: 'Nothing, always the same',
  users: 'The user (sends token)',
  items: 'The item asked about (sends id)',
}

/** Gives every request its share of the traffic, adding up to all of it. */
function shares(names: string[], mix: Record<string, number>): Record<string, number> {
  const total = names.reduce((sum, name) => sum + (mix[name] ?? 0), 0)
  return Object.fromEntries(
    names.map((name) => [name, total ? (mix[name] ?? 0) / total : 1 / names.length]),
  )
}

/** Worked designs that can be put on the canvas. */
const examples = [
  {
    label: 'Load example',
    title: 'Puts an agent that answers questions about orders on the canvas.',
    project: exampleProject,
  },
  {
    label: 'Load loop example',
    title: 'Puts an Agent Loop that writes up an order in three steps on the canvas.',
    project: loopExample,
  },
  {
    label: 'Load dynamic example',
    title: 'Puts an Agent Loop on the canvas whose model picks what to run.',
    project: dynamicExample,
  },
  {
    label: 'Load supervisor example',
    title: 'Puts a supervisor loop on the canvas, with a loop for each of two teams.',
    project: supervisorExample,
  },
  {
    label: 'Load critic example',
    title: 'Puts an Agent Loop on the canvas that repeats until a second LLM passes its reply.',
    project: criticExample,
  },
  {
    label: 'Load approval example',
    title: 'Puts an Agent Loop on the canvas with a step that fails once and one a person must allow.',
    project: approvalExample,
  },
]

export function RequestEditor() {
  const project = useDesignStore((state) => state.project)
  const { setRequests, setRecords, replace } = useDesignStore.getState()
  const { fitView } = useReactFlow()
  const { requests, records, traffic } = project
  const names = requests.map((request) => request.name)
  const entries = project.edges.flatMap((edge) =>
    edge.from === 'users' ? project.nodes.filter((node) => node.id === edge.to) : [],
  )
  const recordsProblem = parseRecords(records).problem

  const add = () => {
    let number = requests.length + 1
    while (names.includes(`request-${number}`)) number++
    const name = `request-${number}`
    const added: ProjectRequest = {
      name,
      path: `/${name}`,
      varies: 'nothing',
      body: '',
      p99Ms: 1000,
      expect: 200,
    }
    // The new one takes an equal part, and the others keep their proportions.
    const part = 1 / (requests.length + 1)
    const others = Object.entries(shares(names, traffic.mix)).map(
      ([other, share]) => [other, share * (1 - part)] as const,
    )
    setRequests([...requests, added], { ...Object.fromEntries(others), [name]: part })
  }

  const change = (index: number, changes: Partial<ProjectRequest>) => {
    const before = requests[index]!
    const next = requests.map((request, i) => (i === index ? { ...request, ...changes } : request))
    if (changes.name === undefined) return setRequests(next)
    // The traffic's share goes by name, so it moves with the name.
    const mix = { ...traffic.mix, [changes.name]: traffic.mix[before.name] ?? 0 }
    delete mix[before.name]
    setRequests(next, mix)
  }

  const remove = (index: number) => {
    const next = requests.filter((_, i) => i !== index)
    setRequests(
      next,
      shares(
        next.map((request) => request.name),
        traffic.mix,
      ),
    )
  }

  return (
    <section className="flex flex-col gap-2" aria-label="Requests">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className={heading}>Requests</h3>
        <button
          type="button"
          className={good}
          onClick={add}
          disabled={requests.length >= MAX_REQUESTS}
        >
          Add request
        </button>
        {examples.map(({ label, title, project }) => (
          <button
            key={label}
            type="button"
            className={button}
            title={`${title} Undo brings yours back.`}
            onClick={() => {
              // Both have either language, so it stays as it was.
              const { language } = useDesignStore.getState().project
              replace({ ...project(), ...(language && { language }) })
              requestAnimationFrame(() => void fitView(FIT))
            }}
          >
            {label}
          </button>
        ))}
      </div>

      <ul className="flex flex-col gap-2">
        {requests.map((request, index) => (
          <li
            key={index}
            aria-label={`Request ${request.name}`}
            className="flex flex-wrap items-start gap-2 rounded-md border border-line p-2"
          >
            <NameField
              value={request.name}
              taken={names.filter((_, i) => i !== index)}
              onChange={(name) => change(index, { name })}
            />
            <label className={labelled}>
              Path
              <input
                className={`${input} w-32`}
                value={request.path}
                maxLength={200}
                onChange={(event) => change(index, { path: event.target.value })}
              />
            </label>
            <label className={labelled}>
              What differs each time
              <select
                className={input}
                value={request.varies}
                onChange={(event) =>
                  change(index, { varies: event.target.value as ProjectRequest['varies'] })
                }
              >
                {Object.entries(varies).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <NumberField
              label="Status expected"
              value={request.expect}
              min={100}
              max={599}
              onChange={(expect) => change(index, { expect: Math.round(expect) })}
            />
            <NumberField
              label="p99 target (ms)"
              value={request.p99Ms}
              min={1}
              max={600_000}
              onChange={(p99Ms) => change(index, { p99Ms: Math.round(p99Ms) })}
            />
            {entries.length > 1 && (
              <label className={labelled}>
                Users send it to
                <select
                  className={input}
                  value={entries.some((node) => node.id === request.to) ? request.to : ''}
                  onChange={(event) => change(index, { to: event.target.value || undefined })}
                >
                  <option value="">Gateway first, then CDN</option>
                  {entries.map((node) => (
                    <option key={node.id} value={node.id}>
                      {displayName(node)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className={`${labelled} min-w-48 flex-1`}>
              Also sends (JSON)
              <input
                className={`${input} w-full font-mono`}
                value={request.body}
                maxLength={2000}
                spellCheck={false}
                onChange={(event) => change(index, { body: event.target.value })}
              />
              {parseBody(request.body).problem && (
                <span className="text-fail">{parseBody(request.body).problem}</span>
              )}
            </label>
            <button
              type="button"
              className={`${danger} mt-4`}
              aria-label={`Remove request ${request.name}`}
              onClick={() => remove(index)}
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
      {requests.length === 0 && <p className="text-muted">No requests yet. Add one to run.</p>}

      <label className={labelled}>
        Records the databases and file storage start with (JSON)
        <textarea
          className={`${input} min-h-20 font-mono`}
          value={records}
          maxLength={20_000}
          spellCheck={false}
          placeholder='{ "order:7": { "status": "shipped" } }'
          onChange={(event) => setRecords(event.target.value)}
        />
      </label>
      {recordsProblem && <p className="text-xs text-fail">{recordsProblem}</p>}
    </section>
  )
}

interface NameFieldProps {
  value: string
  taken: string[]
  onChange: (name: string) => void
}

/** Holds what is typed until it is a name that can be saved. */
function NameField({ value, taken, onChange }: NameFieldProps) {
  const [draft, setDraft] = useState<string | null>(null)
  const problemOf = (name: string) => {
    if (!REQUEST_NAME.test(name)) return 'Letters, numbers and dashes, starting with a letter.'
    return taken.includes(name) ? 'Another request has this name.' : null
  }
  const problem = draft === null ? null : problemOf(draft)

  return (
    <label className={labelled}>
      Name
      <input
        className={`${input} w-32`}
        value={draft ?? value}
        maxLength={40}
        aria-invalid={problem !== null}
        onChange={(event) => {
          const name = event.target.value
          if (problemOf(name)) return setDraft(name)
          setDraft(null)
          onChange(name)
        }}
        onBlur={() => setDraft(null)}
      />
      {problem && <span className="max-w-32 text-fail">{problem}</span>}
    </label>
  )
}
