import type { Tick } from '../engine/load/types.ts'
import { useDesignStore } from '../store/designStore.ts'
import { useDockStore } from '../store/dockStore.ts'
import { useLoadStore } from '../store/loadStore.ts'
import { loadSignature } from '../store/signature.ts'

/**
 * The second of the load test to show on the canvas. Nothing unless the load tab
 * is the chosen one and its results still match the design. Hiding the panel
 * keeps the colours, for a bigger view of them.
 */
export function useLoadTick(): Tick | undefined {
  const showing = useDockStore((state) => state.tab === 'load')
  const result = useLoadStore((state) => state.live?.result ?? state.latest?.result)
  const ranSignature = useLoadStore((state) => state.ranSignature)
  const second = useLoadStore((state) => state.second)
  const current = useDesignStore((state) => loadSignature(state.project) === ranSignature)

  return showing && current ? result?.ticks[second] : undefined
}
