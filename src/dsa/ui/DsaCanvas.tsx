import {
  Background,
  Controls,
  MarkerType,
  ReactFlow,
  useReactFlow,
  type Edge,
  type EdgeChangeset,
  type NodeChangeset,
  type OnConnectEnd,
} from '@xyflow/react'
import { useCallback, useMemo, useState, type DragEvent } from 'react'
import { FIT } from '../../ui/canvas/fit.ts'
import { nameOf, wireId } from '../engine/design.ts'
import { blockKinds, type BlockKind } from '../engine/types.ts'
import { useDsaStore } from '../store/dsaStore.ts'
import { BlockNode, type BlockNodeType } from './BlockNode.tsx'
import { BLOCK_DRAG } from './blockLooks.ts'
import { FlowEdge, UsesEdge } from './FlowEdge.tsx'

interface Size {
  width: number
  height: number
}

const nodeTypes = { block: BlockNode }
const edgeTypes = { flow: FlowEdge, uses: UsesEdge }

const isKind = (value: string): value is BlockKind =>
  (blockKinds as readonly string[]).includes(value)

export function DsaCanvas() {
  const design = useDsaStore((state) => state.design)
  const selectedBlocks = useDsaStore((state) => state.selectedBlocks)
  const selectedWires = useDsaStore((state) => state.selectedWires)
  const notice = useDsaStore((state) => state.notice)
  const { screenToFlowPosition } = useReactFlow()
  // The library measures boxes and needs the sizes handed back to it.
  const [sizes, setSizes] = useState<Record<string, Size>>({})
  // Only a canvas that opens with blocks is fitted to them. An empty one would
  // otherwise be fitted to the first block dropped on it, and move it.
  const [fitFirst] = useState(() => useDsaStore.getState().design.blocks.length > 0)

  const nodes = useMemo<BlockNodeType[]>(
    () =>
      design.blocks.map((block) => {
        const name = nameOf(design, block.id)
        return {
          id: block.id,
          type: 'block',
          position: { x: block.x, y: block.y },
          data: { kind: block.kind, name, setting: block.setting, code: block.code },
          measured: sizes[block.id],
          selected: selectedBlocks.includes(block.id),
          ariaLabel: `${name}, id ${block.id}`,
        }
      }),
    [design, selectedBlocks, sizes],
  )

  const edges = useMemo<Edge[]>(
    () =>
      design.wires.map((wire) => ({
        id: wireId(wire),
        source: wire.from,
        sourceHandle: wire.uses ? 'uses' : 'out',
        target: wire.to,
        type: wire.uses ? 'uses' : 'flow',
        selected: selectedWires.includes(wireId(wire)),
        markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18, color: 'var(--muted)' },
        ariaLabel: `${wire.from} ${wire.uses ? 'uses' : 'sends to'} ${wire.to}`,
      })),
    [design, selectedWires],
  )

  // Removals are ignored here: onDelete reports them all at once, as one undo step.
  const onNodesChange = useCallback((changes: NodeChangeset<BlockNodeType>) => {
    const { move, select } = useDsaStore.getState()
    const moves: { id: string; x: number; y: number }[] = []
    const measured: Record<string, Size> = {}
    let positionChanged = false
    let dragging = false

    for (const change of changes) {
      if (change.type === 'position') {
        positionChanged = true
        dragging ||= change.dragging === true
        if (change.position) moves.push({ id: change.id, ...change.position })
      } else if (change.type === 'dimensions' && change.dimensions) {
        measured[change.id] = change.dimensions
      } else if (change.type === 'select') {
        select('block', change.id, change.selected)
      }
    }
    if (positionChanged) move(moves, dragging)
    if (Object.keys(measured).length > 0) setSizes((old) => ({ ...old, ...measured }))
  }, [])

  const onEdgesChange = useCallback((changes: EdgeChangeset) => {
    const { select } = useDsaStore.getState()
    for (const change of changes) {
      if (change.type === 'select') select('wire', change.id, change.selected)
    }
  }, [])

  // Dropping a wire anywhere on a box counts, not only on its dot. This is also
  // how a refused wire gets its explanation.
  const onConnectEnd = useCallback<OnConnectEnd>((event, state) => {
    if (state.isValid || !state.fromNode || !state.fromHandle) return
    const point = 'changedTouches' in event ? event.changedTouches[0] : event
    if (!point) return
    const dropped = document
      .elementFromPoint(point.clientX, point.clientY)
      ?.closest('.react-flow__node')
      ?.getAttribute('data-id')
    if (!dropped || dropped === state.fromNode.id) return

    const { connect } = useDsaStore.getState()
    if (state.fromHandle.type === 'target') connect(dropped, state.fromNode.id)
    else connect(state.fromNode.id, dropped, state.fromHandle.id === 'uses')
  }, [])

  const onDragOver = (event: DragEvent) => {
    if (!event.dataTransfer.types.includes(BLOCK_DRAG)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }

  const onDrop = (event: DragEvent) => {
    const kind = event.dataTransfer.getData(BLOCK_DRAG)
    if (!isKind(kind)) return
    event.preventDefault()
    const at = screenToFlowPosition({ x: event.clientX, y: event.clientY })
    useDsaStore.getState().add(kind, { x: at.x, y: at.y - 40 })
  }

  return (
    <>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        // A box's position is the middle of its top, so a growing tree stays put.
        nodeOrigin={[0.5, 0]}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={({ source, target, sourceHandle }) =>
          useDsaStore.getState().connect(source, target, sourceHandle === 'uses')
        }
        onConnectEnd={onConnectEnd}
        onDelete={(removed) =>
          useDsaStore.getState().remove(
            removed.nodes.map((node) => node.id),
            removed.edges.map((edge) => edge.id),
          )
        }
        onDragOver={onDragOver}
        onDrop={onDrop}
        deleteKeyCode={['Backspace', 'Delete']}
        fitView={fitFirst}
        fitViewOptions={FIT}
        minZoom={0.25}
      >
        <Background />
        <Controls showInteractive={false} fitViewOptions={FIT} />
      </ReactFlow>
      {design.blocks.length === 0 && (
        <p className="pointer-events-none absolute inset-0 z-10 grid place-content-center p-6 text-center text-sm text-muted">
          Blank canvas. Add a block from the menu, or load an example.
        </p>
      )}
      {notice && (
        <div
          role="alert"
          className="absolute inset-x-3 top-3 z-20 mx-auto flex w-fit max-w-[calc(100%-1.5rem)] items-start gap-3 rounded-md border border-ink bg-surface px-3 py-2 text-sm shadow-md"
        >
          <span aria-hidden="true">⚠</span>
          <span>{notice}</span>
          <button
            type="button"
            aria-label="Dismiss message"
            className="cursor-pointer text-muted"
            onClick={() => useDsaStore.getState().notify(null)}
          >
            ✕
          </button>
        </div>
      )}
    </>
  )
}
