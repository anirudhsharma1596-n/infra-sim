import { components } from '../../catalog/index.ts'
import { hasOwnPolicy } from '../../catalog/settings.ts'
import { useDesignStore } from '../../store/designStore.ts'
import { useDockStore } from '../../store/dockStore.ts'
import { labCode } from '../../store/labStore.ts'
import { CodeEditor } from '../editor/CodeEditor.tsx'
import { button } from './styles.ts'

export function CodePanel() {
  const nodes = useDesignStore((state) => state.project.nodes)
  const selected = useDesignStore((state) => state.selectedNodes)
  const editable = nodes.filter(
    (node) => components[node.type].runtime === 'user-code' || hasOwnPolicy(node),
  )
  const node = selected.length === 1 ? editable.find((other) => other.id === selected[0]) : undefined

  if (!node) {
    return (
      <div className="flex flex-col items-start gap-2 p-3 text-sm">
        <p className="text-muted">
          {editable.length
            ? 'Pick a component to edit its code.'
            : 'Add an API gateway, CDN, app server, agent or tool to write code.'}
        </p>
        <div className="flex flex-wrap gap-2">
          {editable.map((other) => (
            <button
              key={other.id}
              type="button"
              className="cursor-pointer rounded-md border border-line px-2.5 py-1 hover:bg-page"
              onClick={() => useDockStore.getState().openCode(other.id)}
            >
              {other.id}
            </button>
          ))}
        </div>
      </div>
    )
  }

  const copyFromLab = async () => {
    const code = await labCode('cache-eviction')
    useDesignStore.getState().setCode(node.id, code)
  }

  return (
    <div className="flex h-full flex-col">
      {node.type === 'cache' ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-1 text-xs text-muted">
          <p className="min-w-0 flex-1">
            <strong className="text-ink">{node.id}</strong> ·{' '}
            <code>createCache(capacity)</code> returns <code>{'{ get, set }'}</code>. A load test
            tries it on a sample of the keys.
          </p>
          <button type="button" className={button} onClick={() => void copyFromLab()}>
            Copy the lab’s code
          </button>
        </div>
      ) : (
        <p className="border-b border-line px-3 py-1 text-xs text-muted">
          <strong className="text-ink">{node.id}</strong> ·{' '}
          <code>handle(req, send, memory)</code> returns <code>{'{ status, body }'}</code>.{' '}
          <code>await send(id, message)</code> calls a connected component.
        </p>
      )}
      <div className="min-h-0 flex-1">
        <CodeEditor key={node.id} nodeId={node.id} />
      </div>
    </div>
  )
}
