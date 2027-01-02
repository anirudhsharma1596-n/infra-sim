import { assumed } from '../../catalog/facts/aws.ts'
import {
  loopChoices,
  settings,
  valuesOf,
  type ParamDef,
  type Values,
} from '../../catalog/settings.ts'
import { setupOf } from '../../catalog/setup.ts'
import type { ProjectNode } from '../../engine/project.ts'
import { scenarioOf } from '../../scenarios/index.ts'
import { useDesignStore } from '../../store/designStore.ts'
import { labCode } from '../../store/labStore.ts'
import { NumberField } from '../NumberField.tsx'
import { Source } from '../Source.tsx'

const heading = 'text-xs font-semibold tracking-wide text-muted uppercase'

export function Settings({ node }: { node: ProjectNode }) {
  const project = useDesignStore((state) => state.project)
  if (node.type === 'users') return null

  if (project.provider !== 'aws') {
    return (
      <p className="text-muted">
        Azure's settings, prices and limits aren't in yet. The load test uses the AWS sizes and
        shows no cost.
      </p>
    )
  }

  const values = valuesOf(node.type, node.params.aws)
  const { numbers, warnings } = setupOf(project, node)
  // Where tokens are counted from the code, the setting for them does nothing.
  const counted = node.type === 'ai-model' && scenarioOf(project).load.countsTokens
  // A loop's own panel has these, above its steps.
  const above: readonly string[] = node.type === 'agent-loop' ? loopChoices : []
  const shown = settings[node.type].filter(
    (param) =>
      !(counted && param.key === 'tokensIn') &&
      // Only a model that checks a loop's answer says no to it.
      !(param.key === 'rejects' && !node.critic) &&
      // A model is only made to fail to see what an Agent Loop does about it.
      !(node.type === 'ai-model' && !node.loop && param.key.startsWith('fail')) &&
      !above.includes(param.key) &&
      (param.when?.(values) ?? true),
  )

  return (
    <>
      <section className="flex flex-col gap-2" aria-label="Settings">
        <h3 className={heading}>Settings</h3>
        {shown.map((param) => (
          <Setting key={param.key} id={node.id} param={param} values={values} />
        ))}
        {counted && (
          <p className="text-xs text-muted">
            The tokens sent come from what your code sends, at about{' '}
            {assumed.charsPerToken.value} characters a token (estimate).
          </p>
        )}
        {warnings?.map((warning) => (
          <p key={warning} className="text-xs text-warn">
            ▲ {warning}
          </p>
        ))}
      </section>
      <details>
        <summary className={`${heading} cursor-pointer`}>Numbers used, and sources</summary>
        <dl className="mt-1 flex flex-col gap-2">
          {numbers.map(({ label, text, fact }) => (
            <div key={label} className="flex flex-col">
              <dt className="text-muted">{label}</dt>
              <dd>
                {text} <Source {...fact} />
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-xs text-muted">
          AWS figures are for US East (N. Virginia), on demand, without any free tier.
        </p>
      </details>
    </>
  )
}

/** A cache that starts running your code takes it from the eviction lab. */
async function takeLabCode(id: string) {
  const language = useDesignStore.getState().project.language ?? 'javascript'
  const code = await labCode('cache-eviction', language)
  const { project, setCode } = useDesignStore.getState()
  const node = project.nodes.find((other) => other.id === id)
  const field = language === 'python' ? 'python' : 'code'
  if (node && node[field] === undefined) setCode(id, code)
}

export function Setting({ id, param, values }: { id: string; param: ParamDef; values: Values }) {
  function set(value: unknown) {
    useDesignStore.getState().setParam(id, param.key, value)
    if (param.key === 'eviction' && value === 'own') void takeLabCode(id)
  }
  const value = values[param.key]!
  // A choice can say what the chosen one does.
  const text =
    param.kind === 'choice'
      ? (param.options.find((option) => option.value === value)?.help ?? param.help)
      : param.help
  const help = text && <span className="text-xs text-muted">{text}</span>

  if (param.kind === 'number') {
    return (
      <div className="flex flex-col gap-0.5">
        <NumberField
          label={param.unit ? `${param.label} (${param.unit})` : param.label}
          value={value as number}
          min={param.min}
          max={param.max}
          onChange={set}
          onLeave
          className="w-full"
        />
        {help}
      </div>
    )
  }

  if (param.kind === 'toggle') {
    return (
      <div className="flex flex-col gap-0.5">
        <label className="flex items-start gap-2 text-xs">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={value as boolean}
            onChange={(event) => set(event.target.checked)}
          />
          {param.label}
        </label>
        {help}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-0.5">
      <label className="flex flex-col gap-0.5 text-xs text-muted">
        {param.label}
        <select
          className="rounded-md border border-line bg-surface p-1 text-sm text-ink"
          value={value as string}
          onChange={(event) => set(event.target.value)}
        >
          {param.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      {help}
    </div>
  )
}
