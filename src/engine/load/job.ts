// Puts together what the two steps of a load run need.
import { assumed } from '../../catalog/facts/aws.ts'
import { crossZoneMs, hopMs, stepMs, timeoutMs } from '../../catalog/facts/latency.ts'
import { networkOf, setupOf } from '../../catalog/setup.ts'
import { displayName } from '../design.ts'
import { designOf, languageField } from '../logic/job.ts'
import { hasOwnPolicy, valuesOf } from '../../catalog/settings.ts'
import { pythonStarter as emptyPythonCache } from '../../labs/cache/python.ts'
import { starter as emptyCache } from '../../labs/cache/starter.ts'
import type { Scenario } from '../logic/types.ts'
import type { Project } from '../project.ts'
import type { LoadInput, PolicyResult, ProfileJob, RequestProfile } from './types.ts'

/** The caches that run the learner's eviction code, and how much each holds. */
function ownPolicies(project: Project) {
  return project.nodes.filter(hasOwnPolicy).map((node) => {
    const { model } = setupOf(project, node)
    return {
      id: node.id,
      code:
        project.language === 'python' ? (node.python ?? emptyPythonCache) : (node.code ?? emptyCache),
      capacity: model?.kind === 'pool' ? model.memoryItems : 0,
    }
  })
}

/** How many values to measure each DSA component's steps with. */
const measureOf = (project: Project) =>
  Object.fromEntries(
    project.nodes
      .filter((node) => node.type === 'algorithm')
      .map((node) => [node.id, valuesOf(node.type, node.params.aws ?? {}).items as number]),
  )

export function buildProfileJob(project: Project, scenario: Scenario): ProfileJob {
  const { data, load } = scenario
  const caches = ownPolicies(project)
  const measure = measureOf(project)
  return {
    kind: 'profile',
    ...languageField(project),
    seed: project.seed,
    design: designOf(project, scenario),
    requests: load.requests.map(({ name, entry, to, samples, varies, turns, before }) => ({
      name,
      entry,
      ...(to && { to }),
      samples,
      varies,
      ...(turns && { turns }),
      ...(before && { before }),
    })),
    data: {
      ...data,
      database: { ...data.database, ...load.data.database },
      storage: { ...data.storage, ...load.data.storage },
    },
    ...(Object.keys(measure).length > 0 && { measure }),
    ...(caches.length > 0 && {
      policies: { caches, audience: load.audience, mix: project.traffic.mix },
    }),
  }
}

export function buildLoadInput(
  project: Project,
  scenario: Scenario,
  profiles: RequestProfile[],
  policies?: PolicyResult,
): LoadInput {
  const { load } = scenario
  const setups = project.nodes.map((node) => ({ node, ...setupOf(project, node) }))
  const network = networkOf(project)
  // Prices and promises are only in for AWS so far.
  const priced = project.provider === 'aws'

  return {
    seed: project.seed,
    traffic: project.traffic,
    nodes: project.nodes.map((node) => ({ id: node.id, name: displayName(node) })),
    models: Object.fromEntries(
      setups.flatMap(({ node, model }) => (model ? [[node.id, model] as const] : [])),
    ),
    profiles,
    requests: load.requests.map(({ name, label, p99Ms, responseKb }) => ({
      name,
      label,
      p99Ms,
      responseKb,
    })),
    audience: load.audience,
    maxErrorRate: load.maxErrorRate,
    ...(load.countsTokens && { countsTokens: true }),
    ...(policies && { policies }),
    hopMs: hopMs.value,
    stepMs: stepMs.value,
    timeoutMs: load.giveUpMs ?? timeoutMs.value,
    failures: project.failures,
    ...(network && {
      network: { id: network.rules.id, nat: network.rules.nat, zones: network.zones },
    }),
    // A load balancer and a cache's main node each sit in one place per request.
    zones: Object.fromEntries(
      setups.flatMap(({ node, model }) => {
        if (node.type === 'load-balancer' || node.type === 'cache') return [[node.id, 1] as const]
        // Every Cassandra node takes requests. The others have one primary.
        if (model?.kind === 'cluster') {
          const { engine, zones } = model.topology
          return [[node.id, engine === 'cassandra' ? zones : 1] as const]
        }
        const fleet = model?.kind === 'pool' ? model.fleet : undefined
        return fleet ? [[node.id, fleet.zones] as const] : []
      }),
    ),
    crossZoneMs: crossZoneMs.value,
    ...(priced && {
      billing: {
        averageRps: project.traffic.averageRps,
        charges: Object.fromEntries(setups.map(({ node, charges }) => [node.id, charges])),
        natKbPerCall: assumed.natKbPerCall.value,
        files: project.nodes
          .filter((node) => node.type === 'object-storage')
          .map((node) => node.id),
      },
      promises: Object.fromEntries(
        setups.flatMap(({ node, promise }) => (promise ? [[node.id, promise.value] as const] : [])),
      ),
    }),
  }
}
