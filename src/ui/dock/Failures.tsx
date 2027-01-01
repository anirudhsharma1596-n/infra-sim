import { rds } from '../../catalog/facts/aws.ts'
import { valuesOf } from '../../catalog/settings.ts'
import { networkOf } from '../../catalog/setup.ts'
import type { ComponentType } from '../../catalog/types.ts'
import { displayName } from '../../engine/design.ts'
import { SLOW_FACTOR } from '../../engine/load/conditions.ts'
import { failureKinds, type Failure, type FailureKind, type Project } from '../../engine/project.ts'
import { useDesignStore } from '../../store/designStore.ts'
import { NumberField } from '../NumberField.tsx'
import { button } from './styles.ts'

const select = 'rounded-md border border-line bg-surface px-2 py-1 text-sm text-ink'

const kinds: Record<FailureKind, { label: string; types: ComponentType[] | null }> = {
  'kill-server': {
    label: 'Kill a server',
    types: ['app-server', 'cache', 'postgres', 'mongodb', 'cassandra', 'vector-db'],
  },
  'lose-zone': { label: 'Lose a zone', types: null },
  'slow-server': { label: 'Slow one server', types: ['app-server'] },
  slow: {
    label: 'Slow a component',
    types: [
      'api-gateway',
      'cdn',
      'app-server',
      'cache',
      'database',
      'postgres',
      'mongodb',
      'cassandra',
      'object-storage',
      'ai-model',
      'embedding-model',
      'vector-db',
      'agent',
      'tool',
      'payment',
    ],
  },
  'empty-cache': { label: 'Empty a cache', types: ['cache', 'cdn'] },
  'ai-down': { label: 'Model or provider down', types: ['ai-model', 'embedding-model', 'payment'] },
}

/** What a kind of failure can happen to, as [value, label] pairs. */
function targets(project: Project, kind: FailureKind): [string, string][] {
  const { types } = kinds[kind]
  if (!types) {
    const zones = networkOf(project)?.zones ?? 3
    return ['a', 'b', 'c'].slice(0, zones).map((zone) => [zone, `Zone ${zone}`])
  }
  return project.nodes
    .filter((node) => types.includes(node.type))
    .map((node) => [node.id, `${displayName(node)} (${node.id})`])
}

/** Whether the load test can show anything for this failure. */
function hint(project: Project, failure: Failure): string | null {
  const node = project.nodes.find((other) => other.id === failure.target)
  if (failure.kind !== 'lose-zone' && !node) return 'That component is gone, so this does nothing.'
  if (failure.atS >= project.traffic.durationS) return 'This starts after the run ends.'
  if (failure.kind === 'kill-server' && node?.type === 'app-server') {
    const { instances, maxInstances } = valuesOf(node.type, node.params.aws)
    if (maxInstances! > instances!) return 'Auto Scaling replaces the server after about 3 minutes.'
  }
  if (failure.kind === 'kill-server' && node?.type === 'postgres') {
    const { standby } = valuesOf(node.type, node.params.aws)
    if (!standby) return 'This stops the primary. There is no standby.'
    const takesS = rds.failoverS.value
    if (failure.forS > takesS && failure.atS + takesS < project.traffic.durationS) return null
    return `The standby needs about ${takesS} s to take over. To see it, make the failure and the run last longer.`
  }
  return null
}

export function Failures() {
  const project = useDesignStore((state) => state.project)
  const { failures } = project
  const { setFailures } = useDesignStore.getState()
  const change = (index: number, changes: Partial<Failure>) =>
    setFailures(failures.map((item, i) => (i === index ? { ...item, ...changes } : item)))

  const add = () => {
    const kind = failureKinds.find((item) => targets(project, item).length)!
    const atS = Math.min(20, Math.floor(project.traffic.durationS / 3))
    setFailures([...failures, { kind, target: targets(project, kind)[0]![0], atS, forS: 20 }])
  }

  return (
    <fieldset className="flex flex-col items-start gap-2">
      <legend className="mb-1 text-xs font-semibold tracking-wide text-muted uppercase">
        Break things
      </legend>
      {failures.map((failure, index) => {
        const options = targets(project, failure.kind)
        const known = options.some(([value]) => value === failure.target)
        const note = hint(project, failure)
        const slows = failure.kind === 'slow' || failure.kind === 'slow-server'
        return (
          <div key={index} className="flex flex-wrap items-end gap-2" data-testid="failure">
            <label className="flex flex-col gap-0.5 text-xs text-muted">
              Failure
              <select
                className={select}
                value={failure.kind}
                onChange={(event) => {
                  const kind = event.target.value as FailureKind
                  change(index, { kind, target: targets(project, kind)[0]![0] })
                }}
              >
                {failureKinds.map((kind) => (
                  <option key={kind} value={kind} disabled={!targets(project, kind).length}>
                    {kinds[kind].label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-0.5 text-xs text-muted">
              What
              <select
                className={select}
                value={failure.target}
                onChange={(event) => change(index, { target: event.target.value })}
              >
                {!known && <option value={failure.target}>{failure.target}</option>}
                {options.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <NumberField
              label="At second"
              value={failure.atS}
              min={0}
              max={600}
              onChange={(value) => change(index, { atS: Math.round(value) })}
              className="w-20"
            />
            {failure.kind !== 'empty-cache' && (
              <NumberField
                label="For seconds"
                value={failure.forS}
                min={1}
                max={600}
                onChange={(value) => change(index, { forS: Math.round(value) })}
                className="w-20"
              />
            )}
            {slows && (
              <NumberField
                label="Times slower"
                value={failure.factor ?? SLOW_FACTOR}
                min={1}
                max={100}
                onChange={(factor) => change(index, { factor })}
                className="w-20"
              />
            )}
            <button
              type="button"
              className={button}
              aria-label={`Remove failure ${index + 1}`}
              onClick={() => setFailures(failures.filter((_, i) => i !== index))}
            >
              Remove
            </button>
            {note && <p className="basis-full text-xs text-muted">{note}</p>}
          </div>
        )
      })}
      <button type="button" className={button} disabled={failures.length >= 20} onClick={add}>
        + Add a failure
      </button>
    </fieldset>
  )
}
