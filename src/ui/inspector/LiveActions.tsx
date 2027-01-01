import { assumed } from '../../catalog/facts/aws.ts'
import { settings } from '../../catalog/settings.ts'
import { failureKinds, type FailureKind, type ProjectNode } from '../../engine/project.ts'
import { useLoadStore } from '../../store/loadStore.ts'
import { failureTypes } from '../failureTypes.ts'

const button =
  'cursor-pointer rounded-md border border-line px-2.5 py-1 hover:bg-page disabled:cursor-default disabled:opacity-40'
const heading = 'text-xs font-semibold tracking-wide text-muted uppercase'

const actions: Record<FailureKind, string> = {
  'kill-server': 'Kill a server',
  'lose-zone': 'Lose a zone',
  'slow-server': 'Slow one server',
  slow: 'Slow it down',
  'empty-cache': 'Empty it',
  'ai-down': 'Take it down',
}
/** These last until fixed, so doing them twice adds nothing. */
const once: FailureKind[] = ['slow-server', 'slow', 'ai-down']

/** What can be done to a component while a live run plays. */
export function LiveActions({ node }: { node: ProjectNode }) {
  const live = useLoadStore((state) => state.live)
  const second = useLoadStore((state) => state.second)
  const model = live?.input.models[node.id]
  if (!live || !model) return null

  const { change, breakNow } = useLoadStore.getState()
  const fleet = model.kind === 'pool' ? model.fleet : undefined
  const kinds = failureKinds.filter((kind) => failureTypes[kind].types?.includes(node.type))
  if (!fleet && !kinds.length) return null

  const ready = live.result.ticks[second]?.nodes[node.id]?.of ?? 0
  const starting = live.changes.filter(
    (item) =>
      item.kind === 'add-server' &&
      item.target === node.id &&
      item.atS + (fleet?.startS ?? 0) > second,
  ).length
  const most = settings['app-server'].find((setting) => setting.key === 'instances')
  const atMost = ready + starting >= (most?.kind === 'number' ? most.max : Infinity)

  return (
    <section className="flex flex-col items-start gap-1.5" aria-label="Change it now">
      <h3 className={heading}>Change it now</h3>
      <div className="flex flex-wrap gap-1.5">
        {fleet && (
          <>
            <button
              type="button"
              className={button}
              disabled={atMost}
              onClick={() => change({ kind: 'add-server', target: node.id })}
            >
              Add a server
            </button>
            <button
              type="button"
              className={button}
              disabled={ready + starting <= 1}
              onClick={() => change({ kind: 'remove-server', target: node.id })}
            >
              Remove a server
            </button>
          </>
        )}
        {kinds.map((kind) => (
          <button
            key={kind}
            type="button"
            className={button}
            disabled={
              once.includes(kind) &&
              live.failures.some(
                (failure) =>
                  failure.kind === kind &&
                  failure.target === node.id &&
                  failure.atS + failure.forS > second + 1,
              )
            }
            onClick={() => breakNow(kind, node.id)}
          >
            {actions[kind]}
          </button>
        ))}
      </div>
      {fleet && (
        <p className="text-xs text-muted">
          A new server takes about {assumed.serverStartS.value / 60} minutes (estimate).
          {starting > 0 && ` ${starting} starting.`}
        </p>
      )}
    </section>
  )
}
