// A Tool box's own name and id, what the model is told about it, and what a real
// agent SDK lets you set on a tool. Agents and loops are named the same way, so a
// model can pick between them.
import { IconPlus, IconTrash } from '@tabler/icons-react'
import { useState } from 'react'
import { toolOptions, toolOptionsSource, type Support } from '../../catalog/toolOptions.ts'
import type { ProjectNode } from '../../engine/project.ts'
import {
  INPUT_NAME,
  inputTypes,
  MAX_DESCRIPTION,
  MAX_INPUTS,
  MAX_NAME,
  toolDefinition,
  type ToolInput,
} from '../../engine/tools.ts'
import { useDesignStore } from '../../store/designStore.ts'
import { danger, good } from '../buttons.ts'

const heading = 'text-xs font-semibold tracking-wide text-muted uppercase'
const field = 'rounded-md border border-line bg-surface px-2 py-1 text-sm text-ink'

const marks: Record<Support, { mark: string; style: string }> = {
  works: { mark: '✓', style: 'text-pass' },
  partly: { mark: '◐', style: 'text-warn' },
  'not yet': { mark: '○', style: 'text-muted' },
}

/** Text that takes effect when it is left, or on Enter, so typing is one change. */
function TextField({
  label,
  value,
  onDone,
  onType,
  hidden,
  placeholder,
  maxLength,
}: {
  label: string
  value: string
  onDone: (text: string) => void
  onType?: () => void
  /** The label is only read out. */
  hidden?: boolean
  placeholder?: string
  maxLength?: number
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const finish = () => {
    if (draft !== null && draft !== value) onDone(draft)
    setDraft(null)
  }

  return (
    <label className="flex min-w-0 flex-1 flex-col gap-0.5 text-xs text-muted">
      <span className={hidden ? 'sr-only' : ''}>{label}</span>
      <input
        type="text"
        className={`${field} w-full`}
        value={draft ?? value}
        placeholder={placeholder}
        maxLength={maxLength}
        onChange={(event) => {
          setDraft(event.target.value)
          onType?.()
        }}
        onBlur={finish}
        onKeyDown={(event) => event.key === 'Enter' && finish()}
      />
    </label>
  )
}

function Inputs({ node }: { node: ProjectNode }) {
  const [problem, setProblem] = useState<string | null>(null)
  const inputs = node.inputs ?? []
  const save = (next: ToolInput[]) =>
    useDesignStore.getState().setToolDetails(node.id, { inputs: next })
  const change = (at: number, input: Partial<ToolInput>) =>
    save(inputs.map((old, i) => (i === at ? { ...old, ...input } : old)))

  function rename(at: number, name: string) {
    if (!INPUT_NAME.test(name)) {
      setProblem('An input’s name is letters, numbers and _, without spaces.')
    } else if (inputs.some((input, i) => i !== at && input.name === name)) {
      setProblem(`There is already an input called ${name}.`)
    } else change(at, { name })
  }

  function add() {
    let number = 1
    while (inputs.some((input) => input.name === `input${number}`)) number += 1
    save([...inputs, { name: `input${number}`, type: 'string' }])
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <p className="text-xs text-muted">Inputs</p>
      {inputs.map((input, at) => (
        <div key={at} className="flex w-full items-end gap-1">
          <TextField
            label={`Input ${at + 1} name`}
            hidden
            value={input.name}
            maxLength={40}
            onType={() => setProblem(null)}
            onDone={(name) => rename(at, name)}
          />
          <select
            aria-label={`Input ${at + 1} type`}
            className={field}
            value={input.type}
            onChange={(event) => change(at, { type: event.target.value as ToolInput['type'] })}
          >
            {inputTypes.map((type) => (
              <option key={type}>{type}</option>
            ))}
          </select>
          <button
            type="button"
            className={danger}
            aria-label={`Remove input ${input.name}`}
            onClick={() => save(inputs.filter((_, i) => i !== at))}
          >
            <IconTrash size={16} aria-hidden="true" />
          </button>
        </div>
      ))}
      {problem && (
        <p role="alert" className="text-xs text-fail">
          ▲ {problem}
        </p>
      )}
      {inputs.length < MAX_INPUTS && (
        <button type="button" className={good} onClick={add}>
          <IconPlus size={16} aria-hidden="true" />
          Add input
        </button>
      )}
    </div>
  )
}

/** A box's name and id, and the description a model picks it by. */
function Naming({
  node,
  examples,
  help,
}: {
  node: ProjectNode
  examples: { name: string; description: string }
  help: string
}) {
  const [problem, setProblem] = useState<string | null>(null)
  const { setName, changeId, setToolDetails } = useDesignStore.getState()

  return (
    <>
      <TextField
        label="Name"
        value={node.name ?? ''}
        placeholder={`such as ${examples.name}`}
        maxLength={MAX_NAME}
        onDone={(name) => setName(node.id, name)}
      />
      <TextField
        label="Id in code"
        value={node.id}
        maxLength={40}
        onType={() => setProblem(null)}
        onDone={(id) => setProblem(changeId(node.id, id.trim()))}
      />
      {problem && (
        <p role="alert" className="text-xs text-fail">
          ▲ {problem}
        </p>
      )}
      <p className="text-xs text-muted">
        A new id is changed in <code>send(…)</code> and <code>tools</code> lists too.
      </p>
      <label className="flex flex-col gap-0.5 text-xs text-muted">
        Description
        <textarea
          className={`${field} resize-y`}
          rows={3}
          value={node.description ?? ''}
          placeholder={`such as: ${examples.description}`}
          maxLength={MAX_DESCRIPTION}
          aria-describedby="description-help"
          onChange={(event) => setToolDetails(node.id, { description: event.target.value })}
        />
      </label>
      <p id="description-help" className="-mt-1.5 text-xs text-muted">
        {help}
      </p>
    </>
  )
}

/** The name and job of an Agent or an Agent Loop. */
export function AgentNaming({ node }: { node: ProjectNode }) {
  return (
    <section className="flex flex-col gap-2" aria-label="Name and job">
      <h3 className={heading}>Name and job</h3>
      <Naming
        node={node}
        examples={{ name: 'Orders team', description: 'Finds orders and parcels' }}
        help="A loop’s LLM reads this, and picks the box when a question shares its words."
      />
    </section>
  )
}

export function Tool({ node }: { node: ProjectNode }) {
  return (
    <>
      <section className="flex flex-col gap-2" aria-label="Tool">
        <h3 className={heading}>Tool</h3>
        <Naming
          node={node}
          examples={{ name: 'PDF generator', description: 'Makes a PDF file from order rows' }}
          help="The LLM reads this, and picks the tool when a question shares its words."
        />
        <Inputs node={node} />
      </section>
      <details>
        <summary className={`${heading} cursor-pointer`}>What the model sees</summary>
        <pre
          data-testid="tool-definition"
          className="mt-1 rounded-md border border-line bg-page p-2 text-xs break-all whitespace-pre-wrap"
        >
          {JSON.stringify(toolDefinition(node), null, 2)}
        </pre>
      </details>
      <details>
        <summary className={`${heading} cursor-pointer`}>All tool options</summary>
        <div className="mt-1 flex flex-col gap-2">
          {toolOptions.map(({ title, options }) => (
            <section key={title} className="flex flex-col gap-1">
              <h4 className="text-xs font-semibold">{title}</h4>
              <ul className="flex flex-col gap-1 text-xs">
                {options.map(({ name, what, support }) => (
                  <li key={name} className="flex gap-1.5">
                    <span aria-hidden="true" className={marks[support].style}>
                      {marks[support].mark}
                    </span>
                    <span>
                      <code>{name}</code> <span className={marks[support].style}>{support}</span>
                      <span className="block text-muted">{what}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <p className="text-xs text-muted">
            Names from{' '}
            <a
              className="underline underline-offset-2 hover:text-ink"
              href={toolOptionsSource.url}
              target="_blank"
              rel="noreferrer"
            >
              {toolOptionsSource.name}
            </a>
            , checked {toolOptionsSource.checkedOn}.
          </p>
        </div>
      </details>
    </>
  )
}
