import { networkOf } from '../catalog/setup.ts'
import type { ComponentType } from '../catalog/types.ts'
import { displayName } from '../engine/design.ts'
import type { FailureKind, Project } from '../engine/project.ts'

export const failureTypes: Record<FailureKind, { label: string; types: ComponentType[] | null }> = {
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
      'agent-loop',
      'tool',
      'payment',
    ],
  },
  'empty-cache': { label: 'Empty a cache', types: ['cache', 'cdn'] },
  'ai-down': { label: 'Model or provider down', types: ['ai-model', 'embedding-model', 'payment'] },
}

/** What a kind of failure can happen to, as [value, label] pairs. */
export function targets(project: Project, kind: FailureKind): [string, string][] {
  const { types } = failureTypes[kind]
  if (!types) {
    const zones = networkOf(project)?.zones ?? 3
    return ['a', 'b', 'c'].slice(0, zones).map((zone) => [zone, `Zone ${zone}`])
  }
  return project.nodes
    .filter((node) => types.includes(node.type))
    .map((node) => [node.id, `${displayName(node)} (${node.id})`])
}
