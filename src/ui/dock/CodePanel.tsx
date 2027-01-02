import { components } from '../../catalog/index.ts'
import { hasOwnPolicy } from '../../catalog/settings.ts'
import { chooseLanguage } from '../../store/chooseLanguage.ts'
import { useDesignStore } from '../../store/designStore.ts'
import { useDockStore } from '../../store/dockStore.ts'
import { labCode } from '../../store/labStore.ts'
import { CodeEditor } from '../editor/CodeEditor.tsx'
import { LanguageSelect } from '../LanguageSelect.tsx'
import { button } from '../buttons.ts'
import { AlgorithmCode } from './AlgorithmCode.tsx'
import { LoopCode } from './LoopCode.tsx'

export function CodePanel() {
  const nodes = useDesignStore((state) => state.project.nodes)
  const selected = useDesignStore((state) => state.selectedNodes)
  // A DSA component's code can only be read here, but it belongs in the list.
  const editable = nodes.filter(
    (node) => components[node.type].runtime === 'user-code' || node.algorithm || hasOwnPolicy(node),
  )
  const node = selected.length === 1 ? editable.find((other) => other.id === selected[0]) : undefined
  const language = useDesignStore((state) => state.project.language ?? 'javascript')
  const python = language === 'python'
  const select = <LanguageSelect value={language} onChange={(next) => void chooseLanguage(next)} />

  if (!node) {
    return (
      <div className="flex flex-col items-start gap-2 p-3 text-sm">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-muted">
            {editable.length
              ? 'Pick a component to edit its code.'
              : 'Add an API gateway, CDN, app server, agent or tool to write code.'}
          </p>
          {select}
        </div>
        <div className="flex flex-wrap gap-2">
          {editable.map((other) => (
            <button
              key={other.id}
              type="button"
              className={button}
              onClick={() => useDockStore.getState().openCode(other.id)}
            >
              {other.id}
            </button>
          ))}
        </div>
      </div>
    )
  }

  if (node.algorithm) return <AlgorithmCode id={node.id} algorithm={node.algorithm} />

  if (node.type === 'agent-loop') {
    return (
      <div className="flex h-full flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-1 text-xs text-muted">
          <p className="min-w-0 flex-1">
            <strong className="text-ink">{node.id}</strong> · Written from its boxes and settings,
            so it is read only. To write a loop of your own, use an Agent box.
          </p>
          {select}
        </div>
        <LoopCode id={node.id} language={language} />
      </div>
    )
  }

  const copyFromLab = async () => {
    const code = await labCode('cache-eviction', language)
    useDesignStore.getState().setCode(node.id, code)
  }

  return (
    <div className="flex h-full flex-col">
      {node.type === 'cache' ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-1 text-xs text-muted">
          <p className="min-w-0 flex-1">
            <strong className="text-ink">{node.id}</strong> ·{' '}
            <code>{python ? 'create_cache' : 'createCache'}(capacity)</code> returns{' '}
            {python ? (
              <>
                an object with <code>get</code> and <code>set</code>
              </>
            ) : (
              <code>{'{ get, set }'}</code>
            )}
            . A load test tries it on a sample of the keys.
          </p>
          <button type="button" className={button} onClick={() => void copyFromLab()}>
            Copy the lab’s code
          </button>
          {select}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-1 text-xs text-muted">
          <p className="min-w-0 flex-1">
            <strong className="text-ink">{node.id}</strong> ·{' '}
            <code>handle(req, send, memory)</code> returns{' '}
            <code>{python ? "{'status': …, 'body': …}" : '{ status, body }'}</code>.{' '}
            <code>await send(id, message)</code> calls a connected component.
          </p>
          {select}
        </div>
      )}
      <div className="min-h-0 flex-1">
        <CodeEditor key={`${node.id}:${language}`} nodeId={node.id} language={language} />
      </div>
    </div>
  )
}
