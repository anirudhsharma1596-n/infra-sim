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
  'app-server',
  'cache',
  'postgres',
  'mongodb',
  'cassandra',
  'vector-db',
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

  if (target.type === 'app-server' && !inside.includes(source.type)) {
    return {
      ok: false,
      reason: `${from} can't reach ${to}, which is in a private subnet. Put a load balancer in front of it and call that.`,
    }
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
