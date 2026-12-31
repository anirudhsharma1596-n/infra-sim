// Turns a component's settings into what the engine needs: how much it takes,
// what it charges, what AWS promises, and where each number came from.
import type { Charge } from '../engine/cost/cost.ts'
import type { NodeModel } from '../engine/load/types.ts'
import type { NetworkRules } from '../engine/network.ts'
import type { Project, ProjectNode } from '../engine/project.ts'
import {
  alb,
  api,
  assumed,
  bedrock,
  cacheFailoverS,
  cacheTypes,
  cloudfront,
  dynamo,
  ec2Types,
  nat,
  s3,
  sla,
  transfer,
} from './facts/aws.ts'
import { serviceMs } from './facts/latency.ts'
import { official, type Fact } from './facts/types.ts'
import { valuesOf, type Values } from './settings.ts'

/** A number the app relies on, ready to show with where it came from. */
export interface Numbered {
  label: string
  text: string
  fact: Fact
}

export interface Setup {
  /** Null for Users and the virtual network, which handle no requests. */
  model: NodeModel | null
  charges: Charge[]
  /** The share of each month AWS promises it is up. */
  promise: Fact | null
  numbers: Numbered[]
}

export interface Network {
  rules: NetworkRules
  zones: number
}

export function networkOf(project: Project): Network | null {
  const node = project.nodes.find((item) => item.type === 'virtual-network')
  if (!node) return null
  const values = valuesOf('virtual-network', node.params.aws)
  return {
    zones: Number(values.zones),
    rules: {
      id: node.id,
      appPrivate: values.appSubnet === 'private',
      nat: values.nat as NetworkRules['nat'],
      endpoints: values.endpoints === true,
    },
  }
}

const count = (value: number) => value.toLocaleString('en-US')
const usd = (value: number) => `$${value}`

const numbered = (label: string, fact: Fact, text = (value: number) => count(value)) => ({
  label,
  fact,
  text: text(fact.value),
})

const percent = (value: number) => `${+(value * 100).toFixed(3)}%`
const promised = (fact: Fact) => numbered('AWS promises it is up', fact, percent)
const took = (fact: Fact) => numbered('Time to do its own work', fact, (ms) => `${ms} ms`)

const request = (
  what: string,
  usdPerUnit: Fact,
  { per = 1_000_000, units = 1, side = 'read' as 'read' | 'write' } = {},
): Charge => ({
  kind: 'request',
  what,
  side,
  tiers: [{ upTo: null, usd: usdPerUnit.value }],
  per,
  units,
  source: usdPerUnit.source,
  estimate: usdPerUnit.estimate,
})

const internetOut: Charge = {
  kind: 'data-out',
  what: 'Data sent to users',
  pool: 'internet',
  tiers: transfer.outTiers,
  source: transfer.source,
}

/** The load balancer's health checks, if every caller of a node goes through one. */
function balancerFor(project: Project, id: string) {
  const callers = project.edges
    .filter((edge) => edge.to === id)
    .map((edge) => project.nodes.find((node) => node.id === edge.from)!)
  if (!callers.length || callers.some((caller) => caller.type !== 'load-balancer')) return null

  const values = valuesOf('load-balancer', callers[0]!.params.aws)
  const interval = values.healthIntervalS as number
  return {
    leastOutstanding: values.algorithm === 'least-outstanding',
    noticeS: interval * (values.unhealthyThreshold as number),
    rejoinS: interval * alb.healthyThreshold.value,
  }
}

const pool = (
  type: keyof typeof serviceMs,
  atOnce: number,
  spread: number,
  extra: Partial<Extract<NodeModel, { kind: 'pool' }>> = {},
): NodeModel => ({
  kind: 'pool',
  instances: 1,
  servers: atOnce,
  serviceMs: serviceMs[type].value,
  spread,
  queueMax: assumed.queueLength.value,
  memoryItems: 0,
  ...extra,
})

type Builder = (values: Values, project: Project, node: ProjectNode) => Setup

const none: Setup = { model: null, charges: [], promise: null, numbers: [] }

const builders: Record<ProjectNode['type'], Builder> = {
  users: () => none,

  'api-gateway': (values) => {
    const type = api.types[values.apiType as 'http' | 'rest']
    return {
      model: pool('api-gateway', assumed.gatewayAtOnce.value, 0.3, {
        maxRps: values.rateLimit as number,
        timeoutMs: (values.timeoutS as number) * 1000,
      }),
      charges: [
        {
          kind: 'request',
          what: 'Requests',
          side: 'read',
          tiers: type.tiers,
          per: 1_000_000,
          units: 1,
          source: type.source,
          estimate: false,
        },
        internetOut,
      ],
      promise: sla.apiGateway,
      numbers: [
        numbered('AWS’s own rate limit', api.rps, (n) => `${count(n)} requests/s`),
        numbered('Longest timeout', type.timeoutS, (n) => `${n} s`),
        numbered(
          'Price per million requests, first tier',
          official(type.tiers[0]!.usd, type.source),
          usd,
        ),
        numbered('Requests worked on at once', assumed.gatewayAtOnce),
        took(serviceMs['api-gateway']),
        promised(sla.apiGateway),
      ],
    }
  },

  cdn: (values) => ({
    model: pool('cdn', assumed.cdnAtOnce.value, 0.3, {
      memoryItems: assumed.cdnMemoryItems.value,
      ttlSeconds: values.ttlS as number,
      maxRps: cloudfront.rps.value,
    }),
    charges: [
      request('HTTPS requests', cloudfront.usdPerTenThousand, { per: 10_000 }),
      {
        kind: 'data-out',
        what: 'Data sent to users',
        pool: 'cdn',
        tiers: cloudfront.outTiers,
        source: cloudfront.source,
      },
    ],
    promise: sla.cloudfront,
    numbers: [
      numbered('Default TTL', cloudfront.ttlS, (n) => `${count(n)} s`),
      numbered('Request limit', cloudfront.rps, (n) => `${count(n)} requests/s`),
      numbered('Price per 10,000 requests', cloudfront.usdPerTenThousand, usd),
      numbered(
        'Price per GB sent, first 10 TB',
        official(cloudfront.outTiers[0]!.usd, cloudfront.source),
        usd,
      ),
      numbered('Items kept at the edge', assumed.cdnMemoryItems),
      took(serviceMs.cdn),
      promised(sla.cloudfront),
    ],
  }),

  'load-balancer': () => ({
    model: pool('load-balancer', assumed.balancerAtOnce.value, 0.3),
    charges: [
      { kind: 'hourly', what: 'Load balancer', units: 1, usdPerHour: alb.usdPerHour },
      {
        kind: 'capacity-units',
        what: 'Capacity units',
        usdPerHour: alb.usdPerLcuHour,
        connectionsPerS: alb.lcuNewConnectionsPerS.value,
        requestsPerConnection: assumed.requestsPerConnection.value,
        gbPerHour: alb.lcuGbPerHour.value,
      },
      internetOut,
    ],
    promise: sla.alb,
    numbers: [
      numbered('Price per hour', alb.usdPerHour, usd),
      numbered('Price per capacity unit hour', alb.usdPerLcuHour, usd),
      numbered('Healthy checks to use a server again', alb.healthyThreshold),
      numbered('Requests sent over one connection', assumed.requestsPerConnection),
      took(serviceMs['load-balancer']),
      promised(sla.alb),
    ],
  }),

  'app-server': (values, project, node) => {
    const type = ec2Types[values.instanceType as keyof typeof ec2Types]
    const instances = values.instances as number
    const perInstance = values.perInstance as number
    const max = values.maxInstances as number
    const zones = Math.min(Number(values.zones), networkOf(project)?.zones ?? 3)
    // Only servers in two zones or more get the higher promise.
    const promise = zones > 1 && instances > 1 ? sla.ec2TwoZones : sla.ec2OneZone
    return {
      model: {
        kind: 'pool',
        instances,
        servers: instances * perInstance,
        serviceMs: serviceMs['app-server'].value,
        spread: 0.5,
        queueMax: assumed.appQueue.value,
        memoryItems: Math.round(type.memoryGiB.value * assumed.memoryItemsPerGiB.value),
        fleet: {
          max: max > instances ? max : 0,
          zones,
          startS: assumed.serverStartS.value,
          scaleAt: assumed.scaleAtBusy.value,
          balancer: balancerFor(project, node.id),
        },
      },
      charges: [
        {
          kind: 'hourly',
          what: `${values.instanceType} servers`,
          units: instances,
          usdPerHour: type.hourlyUsd,
          ...(max > instances && {
            scaling: {
              max,
              serviceS: serviceMs['app-server'].value / 1000,
              perUnit: perInstance,
              busy: assumed.scaleAtBusy.value,
            },
          }),
        },
      ],
      promise,
      numbers: [
        numbered('vCPUs', type.vcpu),
        numbered('Memory', type.memoryGiB, (n) => `${n} GiB`),
        numbered('Price per server hour', type.hourlyUsd, usd),
        numbered('Requests at once per vCPU', assumed.requestsPerVcpu),
        numbered('Items in memory per GiB', assumed.memoryItemsPerGiB),
        numbered('Requests that can wait', assumed.appQueue),
        numbered('Time for a new server to be ready', assumed.serverStartS, (n) => `${n} s`),
        numbered('Auto Scaling adds above', assumed.scaleAtBusy, (n) => `${percent(n)} busy`),
        took(serviceMs['app-server']),
        promised(promise),
      ],
    }
  },

  cache: (values, project) => {
    const type = cacheTypes[values.nodeType as keyof typeof cacheTypes]
    const replicas = values.replicas as number
    const zones = Math.min(Number(values.zones), networkOf(project)?.zones ?? 3)
    const promise = replicas > 0 && zones > 1 ? sla.cacheMultiZone : sla.cacheOneZone
    return {
      model: pool('cache', assumed.cacheAtOnce.value, 0.3, {
        memoryItems: Math.round(type.memoryGiB.value * assumed.cacheItemsPerGiB.value),
        replicas: {
          replicas,
          zones,
          failoverS: cacheFailoverS.value,
          replaceS: assumed.serverStartS.value,
        },
      }),
      charges: [
        {
          kind: 'hourly',
          what: `${values.nodeType} nodes`,
          units: 1 + replicas,
          usdPerHour: type.hourlyUsd,
        },
      ],
      promise,
      numbers: [
        numbered('Memory', type.memoryGiB, (n) => `${n} GiB`),
        numbered('Price per node hour', type.hourlyUsd, usd),
        numbered('Items held per GiB', assumed.cacheItemsPerGiB),
        numbered('Time to hand over to a replica', cacheFailoverS, (n) => `${n} s`),
        numbered('Time to put a new node in place', assumed.serverStartS, (n) => `${n} s`),
        numbered('Requests worked on at once', assumed.cacheAtOnce),
        took(serviceMs.cache),
        promised(promise),
      ],
    }
  },

  database: (values) => {
    const onDemand = values.capacityMode === 'on-demand'
    const eventual = values.consistency === 'eventual'
    const readUnits = Math.ceil((values.itemKb as number) / dynamo.readUnitKb.value)
    const writeUnits = Math.ceil((values.itemKb as number) / dynamo.writeUnitKb.value)
    const perRead = readUnits * (eventual ? dynamo.eventualReadUnits.value : 1)
    const reads = onDemand ? dynamo.onDemandReads.value : (values.rcu as number)
    const writes = onDemand ? dynamo.onDemandWrites.value : (values.wcu as number)

    const capacity: Charge[] = onDemand
      ? [
          request('Reads', dynamo.readUsdPerMillion, { units: perRead }),
          request('Writes', dynamo.writeUsdPerMillion, { units: writeUnits, side: 'write' }),
        ]
      : [
          { kind: 'hourly', what: 'Read capacity', units: reads, usdPerHour: dynamo.rcuUsdPerHour },
          {
            kind: 'hourly',
            what: 'Write capacity',
            units: writes,
            usdPerHour: dynamo.wcuUsdPerHour,
          },
        ]

    return {
      model: {
        kind: 'limit',
        serviceMs: serviceMs.database.value,
        spread: 0.4,
        readRps: reads / perRead,
        writeRps: writes / writeUnits,
      },
      charges: [
        ...capacity,
        {
          kind: 'storage',
          what: 'Stored data',
          gb: values.storedGb as number,
          usdPerGbMonth: dynamo.storageUsdPerGbMonth,
        },
      ],
      promise: sla.dynamo,
      numbers: [
        ...(onDemand
          ? [
              numbered(
                'Reads a new table can serve',
                dynamo.onDemandReads,
                (n) => `${count(n)} units/s`,
              ),
              numbered(
                'Writes a new table can serve',
                dynamo.onDemandWrites,
                (n) => `${count(n)} units/s`,
              ),
              numbered('Price per million read units', dynamo.readUsdPerMillion, usd),
              numbered('Price per million write units', dynamo.writeUsdPerMillion, usd),
            ]
          : [
              numbered('Price per read unit hour', dynamo.rcuUsdPerHour, usd),
              numbered('Price per write unit hour', dynamo.wcuUsdPerHour, usd),
            ]),
        numbered('One read unit covers', dynamo.readUnitKb, (n) => `${n} KB`),
        numbered('One write unit covers', dynamo.writeUnitKb, (n) => `${n} KB`),
        numbered('Price per GB stored, a month', dynamo.storageUsdPerGbMonth, usd),
        took(serviceMs.database),
        promised(sla.dynamo),
      ],
    }
  },

  'object-storage': (values) => {
    const standard = values.storageClass === 'standard'
    const price = s3.classes[standard ? 'standard' : 'standard-ia']
    const promise = standard ? sla.s3Standard : sla.s3StandardIa
    return {
      model: pool('object-storage', assumed.storageAtOnce.value, 0.5, { maxRps: s3.getRps.value }),
      charges: [
        {
          kind: 'storage',
          what: 'Stored data',
          gb: values.storedGb as number,
          usdPerGbMonth: price.storageUsdPerGbMonth,
        },
        request('Reads', price.getUsdPerThousand, { per: 1000 }),
        { kind: 'data', what: 'Data read back', usdPerGb: price.retrievalUsdPerGb },
      ],
      promise,
      numbers: [
        numbered('Price per GB stored, a month', price.storageUsdPerGbMonth, usd),
        numbered('Price per 1,000 reads', price.getUsdPerThousand, usd),
        numbered('Price per GB read back', price.retrievalUsdPerGb, usd),
        numbered('Reads a second it can take', s3.getRps),
        numbered('Requests worked on at once', assumed.storageAtOnce),
        took(serviceMs['object-storage']),
        promised(promise),
      ],
    }
  },

  'ai-model': (values) => {
    const model = bedrock.models[values.model as keyof typeof bedrock.models]
    return {
      model: {
        kind: 'limit',
        serviceMs: values.latencyMs as number,
        spread: 0.3,
        readRps: (values.requestsPerMinute as number) / 60,
        writeRps: 0,
      },
      charges: [
        request('Tokens sent', model.inputUsdPerMillion, { units: values.tokensIn as number }),
        request('Tokens returned', model.outputUsdPerMillion, {
          units: values.tokensOut as number,
        }),
      ],
      promise: sla.bedrock,
      numbers: [
        numbered('Price per million tokens sent', model.inputUsdPerMillion, usd),
        numbered('Price per million tokens returned', model.outputUsdPerMillion, usd),
        numbered(
          'Default rate limit',
          bedrock.requestsPerMinute,
          (n) => `${count(n)} requests/min`,
        ),
        numbered('Default time to answer', serviceMs['ai-model'], (ms) => `${ms} ms`),
        promised(sla.bedrock),
      ],
    }
  },

  'virtual-network': (values) => {
    const gateways = values.nat === 'none' ? 0 : values.nat === 'one' ? 1 : Number(values.zones)
    return {
      model: null,
      charges: gateways
        ? [
            { kind: 'hourly', what: 'NAT gateways', units: gateways, usdPerHour: nat.usdPerHour },
            { kind: 'data', what: 'Data through NAT', usdPerGb: nat.usdPerGb },
          ]
        : [],
      promise: gateways ? sla.nat : null,
      numbers: [
        numbered('Price per NAT gateway hour', nat.usdPerHour, usd),
        numbered('Price per GB through NAT', nat.usdPerGb, usd),
        numbered('Data one call through NAT carries', assumed.natKbPerCall, (n) => `${n} KB`),
        promised(sla.nat),
      ],
    }
  },
}

export function setupOf(project: Project, node: ProjectNode): Setup {
  return builders[node.type](valuesOf(node.type, node.params.aws), project, node)
}
