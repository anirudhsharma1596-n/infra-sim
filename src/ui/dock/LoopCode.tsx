// The code an Agent Loop runs, to read. It is written from its boxes and
// settings, so it changes with them.
import type { Language } from '../../engine/project.ts'
import { loopCode } from '../../engine/loop.ts'
import { useDesignStore } from '../../store/designStore.ts'

export function LoopCode({ id, language }: { id: string; language: Language }) {
  const nodes = useDesignStore((state) => state.project.nodes)

  return (
    <div className="min-h-0 flex-1 overflow-auto p-3">
      <pre
        aria-label={`Code of ${id}`}
        tabIndex={0}
        className="w-max min-w-full rounded-md border border-line bg-page p-3 font-mono text-xs leading-relaxed"
      >
        {loopCode({ nodes }, id, language)}
      </pre>
    </div>
  )
}
