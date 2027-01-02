// What can reach what when the app servers sit in a private subnet. Everything
// is reachable otherwise.
import type { ComponentType } from '../catalog/types.ts'
import type { ProjectEdge } from './project.ts'

export interface NetworkRules {
  /** The virtual network's id. */
  id: string
  appPrivate: boolean
  nat: 'none' | 'one' | 'per-zone'
  /** Gateway endpoints: a free private way to the database and storage. */
  endpoints: boolean
}

interface Design {
  nodes: { id: string; type: ComponentType }[]
  edges: ProjectEdge[]
  network?: NetworkRules
}

export type Route = { ok: true; via?: string } | { ok: false; reason: string }

/** Inside the virtual network, so no way out is needed. */
const inside: ComponentType[] = [
  'load-balancer',
  'rate-limiter',
  'app-server',
  'cache',
  'postgres',
  'mongodb',
  'cassandra',
  'vector-db',
  'stream',
]
/** Reached by a gateway endpoint. */
const byEndpoint: ComponentType[] = ['database', 'object-storage']

export function route(design: Design, from: string, to: string): Route {
  const { nodes, network } = design
  const source = nodes.find((node) => node.id === from)
  const target = nodes.find((node) => node.id === to)
  if (!network?.appPrivate || !source || !target) return { ok: true }
  // A consumer asks a queue for its messages, so it is the one that reaches out.
  if (source.type === 'queue') return route(design, to, from)
  // A circuit breaker and a DSA component are code inside the server that calls.
  if (target.type === 'circuit-breaker' || target.type === 'algorithm') return { ok: true }
  if (source.type === 'circuit-breaker') {
    const caller = design.edges.find((edge) => edge.to === from)
    if (caller) return route(design, caller.from, to)
  }

  if (target.type === 'app-server' && !inside.includes(source.type)) {
    const fix =
      source.type === 'notifications'
        ? 'Put a queue between them: the server asks the queue for its messages.'
        : 'Put a load balancer in front of it and call that.'
    return { ok: false, reason: `${from} can't reach ${to}, which is in a private subnet. ${fix}` }
  }
  if (source.type !== 'app-server' || inside.includes(target.type)) return { ok: true }

  const endpoint = byEndpoint.includes(target.type)
  if (endpoint && network.endpoints) return { ok: true }
  if (network.nat !== 'none') return { ok: true, via: network.id }

  const fix = endpoint ? 'a NAT gateway or a gateway endpoint' : 'a NAT gateway'
  return {
    ok: false,
    reason: `${from} can't reach ${to} from its private subnet. Add ${fix} in the virtual network's settings.`,
  }
}
