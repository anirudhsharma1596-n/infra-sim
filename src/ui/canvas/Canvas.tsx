import {
  Background,
  Controls,
  MarkerType,
  ReactFlow,
  useReactFlow,
  useViewportStore,
  type Edge,
  type EdgeChangeset,
  type NodeChangeset,
  type OnConnectEnd,
} from '@xyflow/react'
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { components } from '../../catalog/index.ts'
import { limiterTypes } from '../../catalog/rateLimiter.ts'
import { hasOwnPolicy, valuesOf } from '../../catalog/settings.ts'
import { networkOf } from '../../catalog/setup.ts'
import { componentTypes, type ComponentType } from '../../catalog/types.ts'
import { useComponentStore } from '../../dsa/store/componentStore.ts'
import { displayName, isPush, NODE_HEIGHT, NODE_WIDTH } from '../../engine/design.ts'
import { loopArrows } from '../../engine/flow.ts'
import {
  ancestorsOf,
  criticOf,
  decidingProblem,
  emptyProblem,
  handoffsOf,
  loopSize,
  maxRoundsOf,
  maxTurnsOf,
  neededSize,
  picksOf,
  planOf,
  rulesOf,
} from '../../engine/loop.ts'
import type { ProjectNode } from '../../engine/project.ts'
import { edgeId, useDesignStore } from '../../store/designStore.ts'
import { useDockStore } from '../../store/dockStore.ts'
import { useLoadStore } from '../../store/loadStore.ts'
import { usePanelStore } from '../../store/panelStore.ts'
import { useLoadTick } from '../useLoadTick.ts'
import { ComponentNode, type CanvasNode } from './ComponentNode.tsx'
import { FIT } from './fit.ts'
import { LoopNode } from './LoopNode.tsx'
import { arrowShape } from './loopPaths.ts'
import { PushEdge } from './PushEdge.tsx'
import { InsideLoop, Wire } from './TracedEdges.tsx'
import { useTraced } from './useTraced.ts'
import { DRAG_TYPE } from './dragType.ts'
import { typesOf } from '../nav/sections.ts'

interface Size {
  width: number
  height: number
}

const nodeTypes = { component: ComponentNode, loop: LoopNode }

/** What a box in a loop wears: its number, or how a model comes to it. */
function badgeFor(node: ProjectNode, loop: ProjectNode | undefined, handsOver: boolean) {
  if (!loop) return undefined
  if (node.critic) {
    return { badge: { text: '✓' }, said: `checks the answer of ${loop.id}` }
  }
  const number = picksOf(loop) ? node.first : node.step
  if (number !== undefined) {
    return { badge: { text: String(number) }, said: `step ${number} of ${loop.id}` }
  }
  if (node.type === 'ai-model') {
    return { badge: { text: '★' }, said: `picks the steps of ${loop.id}` }
  }
  return handsOver
    ? { badge: { text: '⇒', open: true }, said: `handed the user by the model of ${loop.id}` }
    : { badge: { text: '?', open: true }, said: `picked by the model of ${loop.id}` }
}

/** What an Agent Loop says about itself. */
function loopData(node: ProjectNode, nodes: ProjectNode[]) {
  const held = nodes.filter((other) => other.loop === node.id).length
  const turns = maxTurnsOf(node)
  const how = picksOf(node)
    ? `model picks, ${turns} ${turns === 1 ? 'turn' : 'turns'}`
    : 'in order'
  const rounds = maxRoundsOf(node)
  return {
    need: neededSize(nodes, node.id),
    steps: held,
    how: criticOf(nodes, node.id)
      ? `${how}, up to ${rounds} ${rounds === 1 ? 'round' : 'rounds'}`
      : how,
    problem:
      held > 0 ? (emptyProblem(nodes, node.id) ?? decidingProblem(planOf(nodes, node.id))) : null,
  }
}
const edgeTypes = { wire: Wire, push: PushEdge, loop: InsideLoop }

/** The arrows shown inside loops, with their shapes worked out from the boxes. */
function insideArrows(nodes: readonly ProjectNode[]) {
  const boxes = new Map(
    nodes.map((node) => {
      const loop = node.type === 'agent-loop'
      const size = loop ? loopSize(nodes, node.id) : { width: NODE_WIDTH, height: NODE_HEIGHT }
      return [node.id, { id: node.id, x: node.x, y: node.y, loop, ...size }]
    }),
  )
  return loopArrows(nodes).map((arrow) => {
    const inside = nodes.filter((node) => node.loop === arrow.loop).map((n) => boxes.get(n.id)!)
    const shape = arrowShape(arrow.kind, boxes.get(arrow.from)!, boxes.get(arrow.to)!, inside)
    return { ...arrow, ...shape }
  })
}

const isComponentType = (value: string): value is ComponentType =>
  (componentTypes as readonly string[]).includes(value)

const replicaTag = (count: unknown) =>
  count ? `+${count} ${count === 1 ? 'replica' : 'replicas'}` : null

/** A few words about how a component is set up, shown on its corner. */
function tagFor(node: ProjectNode, network: ReturnType<typeof networkOf>): string | undefined {
  const values = valuesOf(node.type, node.params.aws)
  const vpc = network ? 'VPC' : null
  let parts: (string | null)[] = []
  if (node.type === 'app-server') {
    parts = [`×${values.instances}`, network?.rules.appPrivate ? 'private' : vpc]
  } else if (node.type === 'cache') {
    parts = [replicaTag(values.replicas), vpc]
  } else if (node.type === 'load-balancer') {
    parts = [vpc]
  } else if (node.type === 'rate-limiter') {
    const type = limiterTypes.find((item) => item.value === values.algorithm)!
    parts = [type.label, `${Number(values.limitRps).toLocaleString('en-US')}/s`, vpc]
  } else if (node.type === 'postgres') {
    parts = [replicaTag(values.replicas), values.standby ? 'standby' : null, vpc]
  } else if (node.type === 'mongodb') {
    const shards = values.shards === 1 ? null : `${values.shards} shards`
    parts = [shards, `${values.copies} copies`, vpc]
  } else if (node.type === 'cassandra') {
    parts = [`${values.nodes} nodes`, vpc]
  } else if (node.type === 'vector-db') {
    parts = [replicaTag(values.replicas), values.standby ? 'standby' : null, vpc]
  } else if (node.type === 'agent' || node.type === 'agent-loop' || node.type === 'tool') {
    parts = [`${values.memoryMb} MB`]
  } else if (node.type === 'queue') {
    parts = [`${values.concurrency} at once`]
  } else if (node.type === 'stream') {
    parts = [values.partitions === 1 ? '1 partition' : `${values.partitions} partitions`]
  } else if (node.type === 'websocket') {
    parts = [`${Number(values.connections).toLocaleString('en-US')} connected`]
  } else if (node.type === 'algorithm') {
    parts = [values.keeps ? 'keeps its data' : null]
  }
  return parts.filter(Boolean).join(' · ') || undefined
}

/** Keeps what is in the middle in the middle when a panel is opened or resized. */
function useKeepCentre() {
  const width = useViewportStore((state) => state.width)
  const height = useViewportStore((state) => state.height)
  const { getViewport, setViewport } = useReactFlow()
  const last = useRef({ width, height })

  useEffect(() => {
    const before = last.current
    last.current = { width, height }
    if (!before.width || !before.height || !width || !height) return
    const { x, y, zoom } = getViewport()
    void setViewport({
      x: x + (width - before.width) / 2,
      y: y + (height - before.height) / 2,
      zoom,
    })
  }, [width, height, getViewport, setViewport])
}

/** Picking a component with code shows that code, if the panel is open. */
function showCodeFor(id: string) {
  const node = useDesignStore.getState().project.nodes.find((other) => other.id === id)
  const { tab, show } = useDockStore.getState()
  // On the load tab, picking a component is for reading its numbers.
  if (node && components[node.type].runtime === 'user-code' && tab !== 'load') show('code')
}

/** A double click opens the code of a box that has some. */
function openCodeOf(id: string) {
  const node = useDesignStore.getState().project.nodes.find((other) => other.id === id)
  const runtime = node && components[node.type].runtime
  if (node && (runtime === 'user-code' || node.algorithm || hasOwnPolicy(node))) {
    useDockStore.getState().openCode(id)
  }
}

export function Canvas() {
  useKeepCentre()
  const project = useDesignStore((state) => state.project)
  const selectedNodes = useDesignStore((state) => state.selectedNodes)
  const selectedEdges = useDesignStore((state) => state.selectedEdges)
  const notice = useDesignStore((state) => state.notice)
  const tick = useLoadTick()
  const traced = useTraced()
  const tracing = traced !== null
  const loadRun = useLoadStore((state) => state.live?.input ?? state.latest)
  const playing = useLoadStore((state) => state.playing)
  const { screenToFlowPosition, fitView } = useReactFlow()

  // The load panel is tall, so bring the whole design back into view to show
  // how each component did.
  useEffect(() => {
    if (loadRun) void fitView(FIT)
  }, [loadRun, fitView])
  // Likewise to follow a request, once the panel beside it has taken its height.
  useEffect(() => {
    if (!tracing) return
    const timer = setTimeout(() => void fitView(FIT), 100)
    return () => clearTimeout(timer)
  }, [tracing, fitView])
  // The library measures components and needs the sizes handed back to it.
  const [sizes, setSizes] = useState<Record<string, Size>>({})

  const nodes = useMemo<CanvasNode[]>(() => {
    const network = networkOf(project)
    const handoffs = handoffsOf(project.nodes)
    return project.nodes.map((node) => {
      const loop = node.type === 'agent-loop'
      const size = loop
        ? loopSize(project.nodes, node.id)
        : { width: NODE_WIDTH, height: NODE_HEIGHT }
      const inside = badgeFor(
        node,
        project.nodes.find((other) => other.id === node.loop),
        handoffs.has(node.id),
      )
      const when = inside ? `, ${inside.said}` : ''
      return {
        id: node.id,
        type: loop ? 'loop' : 'component',
        position: { x: node.x, y: node.y },
        // Under its steps and over the loop around it, also when it is selected,
        // which raises a box by 1000.
        ...(loop && {
          zIndex:
            -2000 +
            ancestorsOf(project.nodes, node.id).length -
            (selectedNodes.includes(node.id) ? 1000 : 0),
        }),
        data: {
          componentType: node.type,
          title: displayName(node),
          provider: project.provider,
          load: tick?.nodes[node.id],
          tag: project.provider === 'aws' ? tagFor(node, network) : undefined,
          ...(inside && { badge: inside.badge }),
          ...(inside && rulesOf(node).length > 0 && { rules: rulesOf(node).join(' · ') }),
          ...(loop && loopData(node, project.nodes)),
          ...(traced?.box === node.id && { traced: { note: traced.note, peek: traced.peek } }),
        },
        ...size,
        measured: sizes[node.id],
        selected: selectedNodes.includes(node.id),
        deletable: node.type !== 'users',
        ariaLabel: `${displayName(node)}, id ${node.id}${when}`,
      }
    })
  }, [project, selectedNodes, sizes, tick, traced])

  const edges = useMemo<Edge[]>(() => {
    // A loop's steps are inside it, which says what an arrow would.
    const loops = new Set(
      project.nodes.flatMap((node) => (node.type === 'agent-loop' ? [node.id] : [])),
    )
    const marker = { type: MarkerType.ArrowClosed, width: 20, height: 20, color: 'var(--muted)' }
    /** What is crossing an arrow at the move being shown. */
    const crossing = (id: string) => traced?.tokens.get(id)
    /**
     * Dashes move where requests are going while a load run plays. A finished or
     * paused one stays still, or it would look as if it were still running.
     */
    const flowing = (to: string) => playing && (tick?.nodes[to]?.arrivals ?? 0) > 0
    /** The head of an arrow being crossed is lit with its line. */
    const head = (id: string, plain = marker) =>
      crossing(id) ? { ...plain, color: 'var(--flow)' } : plain
    const inside: Edge[] = insideArrows(project.nodes).map((arrow) => ({
      id: arrow.id,
      type: 'loop',
      source: arrow.from,
      target: arrow.to,
      // A picture of the loop's numbers: it can't be picked or taken away.
      selectable: false,
      deletable: false,
      focusable: false,
      className: 'inside-loop',
      // The way back, and round again, are dashed.
      ...((arrow.kind === 'out' || arrow.kind === 'again') && {
        style: { strokeDasharray: '5 4' },
      }),
      animated: flowing(arrow.kind === 'out' ? arrow.from : arrow.to),
      markerEnd: head(arrow.id, { ...marker, width: 16, height: 16 }),
      data: {
        path: arrow.path,
        side: arrow.side,
        ...(arrow.kind === 'again' &&
          arrow.label && { label: { ...arrow.label, text: 'no' } }),
        token: crossing(arrow.id),
      },
      ariaLabel: `${arrow.from} leads to ${arrow.to} in ${arrow.loop}`,
    }))
    const connections: Edge[] = project.edges
      .filter((edge) => !loops.has(edge.from))
      .map((edge) => ({
        id: edgeId(edge),
        source: edge.from,
        target: edge.to,
        selected: selectedEdges.includes(edgeId(edge)),
        // A server sending to users goes round underneath, dashed.
        ...(crossing(edgeId(edge)) && {
          type: 'wire',
          data: { token: crossing(edgeId(edge)) },
        }),
        ...(isPush(project, edge) && { type: 'push', style: { strokeDasharray: '6 4' } }),
        animated: flowing(edge.to),
        markerEnd: head(edgeId(edge)),
        ariaLabel: `${edge.from} calls ${edge.to}`,
      }))
    return [...connections, ...inside]
  }, [project, selectedEdges, tick, playing, traced])

  // Removals are ignored here: onDelete reports them all at once, as one undo step.
  const onNodesChange = useCallback((changes: NodeChangeset<CanvasNode>) => {
    const { move, setSelected } = useDesignStore.getState()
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
        setSelected('node', change.id, change.selected)
        if (change.selected) showCodeFor(change.id)
      }
    }
    if (positionChanged) move(moves, dragging)
    if (Object.keys(measured).length > 0) setSizes((old) => ({ ...old, ...measured }))
  }, [])

  const onEdgesChange = useCallback((changes: EdgeChangeset) => {
    const { setSelected } = useDesignStore.getState()
    for (const change of changes) {
      if (change.type === 'select') setSelected('edge', change.id, change.selected)
    }
  }, [])

  // Dropping a connection anywhere on a component counts, not only on its dot.
  // This is also how a refused connection gets its explanation.
  const onConnectEnd = useCallback<OnConnectEnd>((event, state) => {
    if (state.isValid || !state.fromNode || !state.fromHandle) return
    const point = 'changedTouches' in event ? event.changedTouches[0] : event
    if (!point) return
    const dropped = document
      .elementFromPoint(point.clientX, point.clientY)
      ?.closest('.react-flow__node')
      ?.getAttribute('data-id')
    if (!dropped || dropped === state.fromNode.id) return

    const { connect } = useDesignStore.getState()
    if (state.fromHandle.type === 'source') connect(state.fromNode.id, dropped)
    else connect(dropped, state.fromNode.id)
  }, [])

  const onDragOver = (event: DragEvent) => {
    if (!event.dataTransfer.types.includes(DRAG_TYPE)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }

  const onDrop = (event: DragEvent) => {
    // What follows the first colon is a box's kind, or a component's name.
    const [type = '', ...rest] = event.dataTransfer.getData(DRAG_TYPE).split(':')
    const kind = rest.join(':')
    if (!isComponentType(type)) return
    event.preventDefault()
    const algorithm =
      type === 'algorithm'
        ? useComponentStore.getState().saved.find((saved) => saved.name === kind)
        : undefined
    if (type === 'algorithm' && !algorithm) return
    const at = screenToFlowPosition({ x: event.clientX, y: event.clientY })
    const setting = typesOf[type]?.setting
    useDesignStore
      .getState()
      .add(
        type,
        { x: at.x - NODE_WIDTH / 2, y: at.y - NODE_HEIGHT / 2 },
        setting && kind ? { [setting]: kind } : undefined,
        algorithm,
      )
  }

  return (
    <>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        // Also for the box that is already selected, whose tab may not be showing.
        onNodeClick={() => usePanelStore.getState().show('box')}
        onNodeDoubleClick={(_, { id }) => openCodeOf(id)}
        onEdgesChange={onEdgesChange}
        onConnect={({ source, target }) => useDesignStore.getState().connect(source, target)}
        onConnectEnd={onConnectEnd}
        onDelete={(removed) =>
          useDesignStore.getState().remove(
            removed.nodes.map((node) => node.id),
            // Arrows inside a loop only picture it, and are not connections.
            removed.edges
              .filter((edge) => edge.type !== 'loop')
              .map((edge) => ({ from: edge.source, to: edge.target })),
          )
        }
        onDragOver={onDragOver}
        onDrop={onDrop}
        deleteKeyCode={['Backspace', 'Delete']}
        fitView
        fitViewOptions={FIT}
        minZoom={0.25}
      >
        <Background />
        <Controls showInteractive={false} fitViewOptions={FIT} />
      </ReactFlow>
      {notice && (
        <div
          role="alert"
          className="absolute inset-x-3 top-3 z-10 mx-auto flex w-fit max-w-[calc(100%-1.5rem)] items-start gap-3 rounded-md border border-ink bg-surface px-3 py-2 text-sm shadow-md"
        >
          <span aria-hidden="true">⚠</span>
          <span>{notice}</span>
          <button
            type="button"
            aria-label="Dismiss message"
            className="cursor-pointer text-muted"
            onClick={() => useDesignStore.getState().notify(null)}
          >
            ✕
          </button>
        </div>
      )}
    </>
  )
}
