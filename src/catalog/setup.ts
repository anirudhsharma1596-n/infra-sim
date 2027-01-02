// Turns a component's settings into what the engine needs: how much it takes,
// what it charges, what AWS promises, and where each number came from.
import type { Charge } from '../engine/cost/cost.ts'
import type { NodeModel } from '../engine/load/types.ts'
import type { LimiterRule } from '../engine/load/limiter.ts'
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
  ebs,
  ec2Types,
  embeddings,
  lambda,
  msk,
  mskBrokers,
  nat,
  rds,
  s3,
  sla,
  sns,
  socket,
  sqs,
  transfer,
} from './facts/aws.ts'
import * as engines from './facts/engines.ts'
import { serviceMs, stepMs, } from './facts/latency.ts'
import { near, official, type Fact } from './facts/types.ts'
import { valuesOf, type Values } from './settings.ts'
import type { ComponentType } from './types.ts'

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
  /** Choices that are allowed but risky, in words. */
  warnings?: string[]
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
  { per = 1_000_000, units = 1, side = 'read' as 'read' | 'write', tokens = false } = {},
): Charge => ({
  kind: 'request',
  what,
  side,
  ...(tokens && { tokens }),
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

/** What a server asks for its work, rather than being sent it. */
const asked = (type: ComponentType) => type === 'queue' || type === 'stream'

/**
 * How servers that are gone stop getting work: a load balancer's health checks,
 * or a queue or a stream, which only give work to a server that asks. Null if
 * some caller is neither.
 */
/** What calls a component. A circuit breaker is part of whatever calls it. */
function callersOf(project: Project, id: string): ProjectNode[] {
  return project.edges
    .filter((edge) => edge.to === id)
    .map((edge) => project.nodes.find((node) => node.id === edge.from)!)
    .flatMap((node) => (node.type === 'circuit-breaker' ? callersOf(project, node.id) : [node]))
}

function balancerFor(project: Project, id: string) {
  const callers = project.edges
    .filter((edge) => edge.to === id)
    .map((edge) => project.nodes.find((node) => node.id === edge.from)!)
  if (callers.length && callers.every((caller) => asked(caller.type))) {
    return { pull: true, leastOutstanding: true, noticeS: 0, rejoinS: 0 }
  }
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

type Topology = Extract<NodeModel, { kind: 'cluster' }>['topology']

/** A database on servers that each take `vcpu` times a few requests at once. */
const cluster = (
  readMs: number,
  vcpu: number,
  writeMs: number,
  topology: Topology,
): NodeModel => ({
  kind: 'cluster',
  readMs,
  writeMs,
  spread: 0.4,
  queueMax: assumed.databaseQueue.value,
  atOnce: vcpu * assumed.dbAtOncePerVcpu.value,
  topology,
})

const clusterNumbers = (type: 'postgres' | 'mongodb' | 'cassandra', writeMs: Fact) => [
  numbered('Requests at once per vCPU', assumed.dbAtOncePerVcpu),
  numbered('Time for a read', serviceMs[type], (ms) => `${ms} ms`),
  numbered('Time for a write', writeMs, (ms) => `${ms} ms`),
  numbered('Requests that can wait', assumed.databaseQueue),
]

/** A server price by the hour, for `units` of them, and a disk for each copy of the data. */
const ownServers = (
  typeName: string,
  usdPerHour: Fact,
  units: number,
  storedGb: number,
): Charge[] => [
  { kind: 'hourly', what: `${typeName} servers`, units, usdPerHour },
  { kind: 'storage', what: 'Disks', gb: storedGb, usdPerGbMonth: ebs.gp3UsdPerGbMonth },
]

/** What AWS promises for the EC2 servers underneath. */
const serverPromise = (zones: number, copies: number) =>
  zones > 1 && copies > 1 ? sla.ec2TwoZones : sla.ec2OneZone

/** An RDS primary, with its standby and read replicas, and the disk each keeps. */
function onRds(
  typeName: keyof typeof rds.types,
  standby: boolean,
  replicas: number,
  storedGb: number,
): Charge[] {
  const type = rds.types[typeName]
  const charges: Charge[] = [
    {
      kind: 'hourly',
      what: `${typeName} ${standby ? 'primary and standby' : 'primary'}`,
      units: 1,
      usdPerHour: standby ? type.standbyHourlyUsd : type.hourlyUsd,
    },
    {
      kind: 'storage',
      what: 'Stored data',
      gb: storedGb,
      usdPerGbMonth: standby ? rds.standbyStorageUsdPerGbMonth : rds.storageUsdPerGbMonth,
    },
  ]
  if (replicas > 0) {
    charges.splice(1, 0, {
      kind: 'hourly',
      what: `${typeName} read replicas`,
      units: replicas,
      usdPerHour: type.hourlyUsd,
    })
    charges.push({
      kind: 'storage',
      what: 'Data on the replicas',
      gb: storedGb * replicas,
      usdPerGbMonth: rds.storageUsdPerGbMonth,
    })
  }
  return charges
}

const GIB = 1024 ** 3
const gib = (bytes: number) => `${(bytes / GIB).toFixed(2)} GiB`

/** The length of the design's vectors: its embedding model's, or the usual one. */
function dimensionsOf(project: Project): number {
  const model = project.nodes.find((node) => node.type === 'embedding-model')
  return Number(valuesOf('embedding-model', model?.params.aws ?? {}).dimensions)
}

/** Your code on Lambda, paid for by the request and by the time it runs. */
const onLambda =
  (type: 'agent' | 'agent-loop' | 'tool'): Builder =>
  (values) => {
    const memory = values.memoryMb as number
    // More memory brings more of a CPU, and one thread can't use more than one.
    const speed = Math.min(1, memory / lambda.mbPerVcpu.value)
    // What a tool's work takes, such as making a PDF, comes on top of its code.
    const work = type === 'tool' ? (values.workMs as number) : 0
    return {
      model: {
        kind: 'function',
        concurrency: values.concurrency as number,
        serviceMs: serviceMs[type].value / speed + work,
        spread: 0.5,
        timeoutMs: (values.timeoutS as number) * 1000,
      },
      charges: [
        request('Requests', lambda.usdPerMillionRequests),
        {
          kind: 'run-time',
          what: 'Running time',
          gb: memory / 1024,
          tiers: lambda.gbSecondTiers,
          source: lambda.source,
        },
      ],
      promise: sla.lambda,
      numbers: [
        numbered('Price per million requests', lambda.usdPerMillionRequests, usd),
        numbered(
          'Price per GB of memory, each second',
          official(lambda.gbSecondTiers[0]!.usd, lambda.source),
          usd,
        ),
        numbered('Most running at once, by default', lambda.concurrency),
        numbered('Memory that brings one vCPU', lambda.mbPerVcpu, (n) => `${count(n)} MB`),
        numbered('Most memory', lambda.maxMemoryMb, (n) => `${count(n)} MB`),
        numbered('Longest time limit', lambda.maxTimeoutS, (n) => `${count(n)} s`),
        numbered('Time for its own code with one vCPU', serviceMs[type], (ms) => `${ms} ms`),
        promised(sla.lambda),
      ],
    }
  }

type Builder = (values: Values, project: Project, node: ProjectNode) => Setup

const none: Setup = { model: null, charges: [], promise: null, numbers: [] }

const builders: Record<ProjectNode['type'], Builder> = {
  users: () => none,

  // Code inside the server that calls: nothing of its own to run or to pay for.
  algorithm: () => ({
    ...none,
    numbers: [numbered('Time for one step of your code', stepMs, (ms) => `${ms * 1000} µs`)],
  }),

  websocket: (values) => ({
    // A managed service: past its quota it turns messages away.
    model: {
      kind: 'limit',
      serviceMs: serviceMs.websocket.value,
      spread: 0.3,
      readRps: values.rateLimit as number,
      writeRps: 0,
    },
    charges: [
      {
        kind: 'request',
        what: 'Messages in and out',
        side: 'read',
        tiers: socket.messageTiers,
        per: 1_000_000,
        units: 1,
        source: socket.source,
        estimate: false,
      },
      {
        kind: 'connection-minutes',
        what: 'Open connections',
        connections: values.connections as number,
        usdPerMillion: socket.usdPerMillionMinutes,
      },
    ],
    promise: sla.apiGateway,
    numbers: [
      numbered('Messages a second, for the whole account', socket.rps),
      numbered('New connections a second', socket.connectsPerS),
      numbered('Longest a connection stays open', socket.maxHours, (n) => `${n} hours`),
      numbered('Closed after no messages for', socket.idleMinutes, (n) => `${n} minutes`),
      numbered('Largest message', socket.maxMessageKb, (n) => `${n} KB`),
      numbered(
        'Price per million messages, first tier',
        official(socket.messageTiers[0]!.usd, socket.source),
        usd,
      ),
      numbered('Price per million connection minutes', socket.usdPerMillionMinutes, usd),
      took(serviceMs.websocket),
      promised(sla.apiGateway),
    ],
  }),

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

  'circuit-breaker': (values) => ({
    // Code inside the server that calls: no time of its own to speak of, and
    // nothing more to pay for or to be promised.
    model: {
      kind: 'breaker',
      failShare: (values.failPct as number) / 100,
      openS: values.openS as number,
      probes: values.probes as number,
      serviceMs: 0,
      spread: 0,
    },
    charges: [],
    promise: null,
    numbers: [took(serviceMs['circuit-breaker'])],
  }),

  'rate-limiter': (values) => {
    const type = ec2Types['t3.small']
    const servers = assumed.limiterServers.value
    const leaky = values.algorithm === 'leaky-bucket'
    return {
      model: {
        kind: 'limiter',
        algorithm: values.algorithm as LimiterRule['algorithm'],
        rps: values.limitRps as number,
        windowS: values.windowS as number,
        burst: (leaky ? values.queueSize : values.bucketSize) as number,
        serviceMs: serviceMs['rate-limiter'].value,
        spread: 0.3,
      },
      charges: [
        { kind: 'hourly', what: 't3.small servers', units: servers, usdPerHour: type.hourlyUsd },
        internetOut,
      ],
      promise: sla.ec2TwoZones,
      numbers: [
        numbered('Servers it runs on', assumed.limiterServers),
        numbered('Price per server hour', type.hourlyUsd, usd),
        took(serviceMs['rate-limiter']),
        promised(sla.ec2TwoZones),
      ],
    }
  },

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
        vcpus: type.vcpu.value,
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

  postgres: (values, project, node) => {
    const typeName = values.instanceType as keyof typeof rds.types
    const type = rds.types[typeName]
    const replicas = values.replicas as number
    // A network has at least two zones, so there is always room for a standby.
    const zones = networkOf(project)?.zones ?? 3
    const standby = values.standby === true
    const storedGb = values.storedGb as number
    const maxConnections = Math.min(
      rds.maxConnections.value,
      Math.floor((type.memoryGiB.value * 1024 ** 3) / rds.bytesPerConnection.value),
    )
    const writeMs = assumed.postgresWriteMs.value + (standby ? assumed.replicationMs.value : 0)
    const callers = callersOf(project, node.id)
      .filter((caller) => caller.type === 'app-server')
      .map((caller) => caller.id)
    const promise = standby ? sla.rdsTwoZones : sla.rdsOneZone

    const charges = onRds(typeName, standby, replicas, storedGb)

    return {
      model: cluster(serviceMs.postgres.value, type.vcpu.value, writeMs, {
        engine: 'postgres',
        replicas,
        standby,
        zones,
        failoverS: rds.failoverS.value,
        maxConnections,
        connectionsPerServer: values.connections as number,
        callers,
      }),
      charges,
      promise,
      numbers: [
        numbered('vCPUs', type.vcpu),
        numbered('Memory', type.memoryGiB, (n) => `${n} GiB`),
        numbered('Price per instance hour', type.hourlyUsd, usd),
        numbered('Price per hour with a standby', type.standbyHourlyUsd, usd),
        numbered('Price per GB stored, a month', rds.storageUsdPerGbMonth, usd),
        numbered('Memory per connection', rds.bytesPerConnection, (n) => `${count(n)} bytes`),
        numbered('Most connections on any size', rds.maxConnections),
        numbered('Most read replicas', rds.maxReplicas),
        numbered('Time for the standby to take over', rds.failoverS, (n) => `${n} s`),
        ...clusterNumbers('postgres', assumed.postgresWriteMs),
        numbered('Extra time to write to the standby', assumed.replicationMs, (n) => `${n} ms`),
        promised(promise),
      ],
    }
  },

  mongodb: (values, project) => {
    const typeName = values.instanceType as keyof typeof ec2Types
    const type = ec2Types[typeName]
    const shards = values.shards as number
    const copies = Number(values.copies)
    const zones = Math.min(Number(values.zones), networkOf(project)?.zones ?? 3)
    const majority = values.writeConcern === 'majority'
    const writeMs =
      assumed.mongodbWriteMs.value + (majority && copies > 1 ? assumed.replicationMs.value : 0)
    const promise = serverPromise(zones, copies)
    const warnings = []
    if (copies === 1) {
      warnings.push('With one copy, part of the data is gone while its server is down.')
    } else if (!majority) {
      warnings.push('Write concern 1: a write can be lost if the primary stops before copying it.')
    }

    return {
      model: cluster(serviceMs.mongodb.value, type.vcpu.value, writeMs, {
        engine: 'mongodb',
        shards,
        copies,
        zones,
        electionS: engines.mongodb.electionS.value,
        majorityWrites: majority,
      }),
      charges: ownServers(
        typeName,
        type.hourlyUsd,
        shards * copies,
        (values.storedGb as number) * copies,
      ),
      promise,
      warnings,
      numbers: [
        numbered('vCPUs', type.vcpu),
        numbered('Price per server hour', type.hourlyUsd, usd),
        numbered('Price per GB of disk, a month', ebs.gp3UsdPerGbMonth, usd),
        numbered('Time to elect a new primary', engines.mongodb.electionS, (n) => `${n} s`),
        numbered('Most copies that can vote', engines.mongodb.maxVotingMembers),
        ...clusterNumbers('mongodb', assumed.mongodbWriteMs),
        numbered('Extra time to wait for a majority', assumed.replicationMs, (n) => `${n} ms`),
        promised(promise),
      ],
    }
  },

  cassandra: (values, project) => {
    const typeName = values.instanceType as keyof typeof ec2Types
    const type = ec2Types[typeName]
    const nodes = values.nodes as number
    const copies = Math.min(values.copies as number, nodes)
    const zones = Math.min(Number(values.zones), networkOf(project)?.zones ?? 3)
    const quorum = engines.quorum(copies)
    const needs = (level: unknown) =>
      level === 'one' ? 1 : level === 'all' ? copies : quorum.value
    const readNeeds = needs(values.readLevel)
    const writeNeeds = needs(values.writeLevel)
    const promise = serverPromise(zones, copies)
    const warnings = []
    if ((values.copies as number) > nodes) {
      warnings.push(`There are only ${nodes} nodes, so there are ${copies} copies of each key.`)
    }
    if (readNeeds + writeNeeds <= copies) {
      warnings.push(
        'A read can miss the latest write: the copies read and written don’t have to overlap.',
      )
    }

    return {
      model: cluster(serviceMs.cassandra.value, type.vcpu.value, assumed.cassandraWriteMs.value, {
        engine: 'cassandra',
        nodes,
        copies,
        readNeeds,
        writeNeeds,
        zones,
      }),
      charges: ownServers(
        typeName,
        type.hourlyUsd,
        nodes,
        (values.storedGb as number) * copies,
      ),
      promise,
      warnings,
      numbers: [
        numbered('vCPUs', type.vcpu),
        numbered('Price per server hour', type.hourlyUsd, usd),
        numbered('Price per GB of disk, a month', ebs.gp3UsdPerGbMonth, usd),
        numbered('Copies a quorum needs', quorum),
        ...clusterNumbers('cassandra', assumed.cassandraWriteMs),
        promised(promise),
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
        request('Tokens sent', model.inputUsdPerMillion, {
          units: values.tokensIn as number,
          tokens: true,
        }),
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

  'embedding-model': (values) => ({
    model: {
      kind: 'limit',
      serviceMs: values.latencyMs as number,
      spread: 0.3,
      readRps: (values.requestsPerMinute as number) / 60,
      writeRps: 0,
    },
    charges: [
      request('Tokens sent', embeddings.inputUsdPerMillion, { units: values.tokens as number }),
    ],
    promise: sla.bedrock,
    numbers: [
      numbered('Price per million tokens', embeddings.inputUsdPerMillion, usd),
      numbered(
        'Default rate limit',
        embeddings.requestsPerMinute,
        (n) => `${count(n)} requests/min`,
      ),
      numbered('Longest vector it makes', embeddings.longestVector),
      numbered('Tokens in each text', assumed.embedTokens),
      numbered('Default time to answer', serviceMs['embedding-model'], (ms) => `${ms} ms`),
      promised(sla.bedrock),
    ],
  }),

  'vector-db': (values, project) => {
    const typeName = values.instanceType as keyof typeof rds.types
    const type = rds.types[typeName]
    const replicas = values.replicas as number
    const standby = values.standby === true
    const vectors = values.vectors as number
    const dimensions = dimensionsOf(project)

    const indexBytes =
      vectors *
      engines.vectorIndex.overhead.value *
      (4 * dimensions + 8 * engines.vectorIndex.linksPerVector.value)
    const room = type.memoryGiB.value * GIB * assumed.indexMemoryShare.value
    const fits = indexBytes <= room
    const slowdown = assumed.diskSearchSlowdown.value
    const readMs = serviceMs['vector-db'].value * (fits ? 1 : slowdown)
    const writeMs = assumed.vectorWriteMs.value + (standby ? assumed.replicationMs.value : 0)
    // The index, the vectors themselves and the passage beside each.
    const storedGb =
      (indexBytes + vectors * (4 * dimensions + assumed.passageBytes.value)) / GIB
    const promise = standby ? sla.rdsTwoZones : sla.rdsOneZone

    return {
      // It runs on PostgreSQL, so it fails over and scales like PostgreSQL.
      model: cluster(readMs, type.vcpu.value, writeMs, {
        engine: 'postgres',
        replicas,
        standby,
        zones: networkOf(project)?.zones ?? 3,
        failoverS: rds.failoverS.value,
        maxConnections: rds.maxConnections.value,
        // Connections aren't counted here.
        connectionsPerServer: 0,
        callers: [],
      }),
      charges: onRds(typeName, standby, replicas, storedGb),
      promise,
      warnings: fits
        ? []
        : [
            `The index doesn’t fit in memory (about ${gib(indexBytes)} needed, ${gib(room)} to hold it), so searches read the disk and take about ${slowdown}× longer.`,
          ],
      numbers: [
        numbered('vCPUs', type.vcpu),
        numbered('Memory', type.memoryGiB, (n) => `${n} GiB`),
        numbered(
          'Index size',
          near(
            indexBytes,
            engines.vectorIndex.overhead.source!,
            'Worked out from the number and length of the vectors',
          ),
          gib,
        ),
        numbered('Share of memory the index can stay in', assumed.indexMemoryShare, percent),
        numbered(
          'Numbers in each vector',
          official(dimensions, embeddings.longestVector.source!, 'Set on the embedding model'),
        ),
        numbered('Links kept for each vector', engines.vectorIndex.linksPerVector),
        numbered('Index overhead', engines.vectorIndex.overhead, (n) => `${n}×`),
        numbered('Price per instance hour', type.hourlyUsd, usd),
        numbered('Price per hour with a standby', type.standbyHourlyUsd, usd),
        numbered('Price per GB stored, a month', rds.storageUsdPerGbMonth, usd),
        numbered('Time for the standby to take over', rds.failoverS, (n) => `${n} s`),
        numbered('Requests at once per vCPU', assumed.dbAtOncePerVcpu),
        numbered('Time for a search in memory', serviceMs['vector-db'], (ms) => `${ms} ms`),
        numbered('Searches from disk are slower by', assumed.diskSearchSlowdown, (n) => `${n}×`),
        numbered('Time to add a vector', assumed.vectorWriteMs, (ms) => `${ms} ms`),
        promised(promise),
      ],
    }
  },

  agent: onLambda('agent'),
  'agent-loop': onLambda('agent-loop'),
  tool: onLambda('tool'),

  queue: (values) => ({
    model: {
      kind: 'queue',
      concurrency: values.concurrency as number,
      serviceMs: serviceMs.queue.value,
      spread: 0.3,
    },
    charges: [
      {
        kind: 'request',
        what: 'Messages sent, received and deleted',
        side: 'read',
        tiers: sqs.tiers,
        per: 1_000_000,
        units: sqs.requestsPerMessage.value,
        source: sqs.source,
        estimate: false,
      },
    ],
    promise: sla.sqs,
    numbers: [
      numbered(
        'Price per million requests, first tier',
        official(sqs.tiers[0]!.usd, sqs.source),
        usd,
      ),
      numbered('Requests for each message', sqs.requestsPerMessage),
      numbered('Largest message', sqs.maxMessageKb, (n) => `${count(n)} KB`),
      numbered('Messages are kept for', sqs.keptDays, (n) => `${n} days`),
      numbered('Time to handle a message before it is given out again', sqs.visibilityS, (n) => `${n} s`),
      numbered('Messages being handled at once, at most', sqs.inFlight),
      took(serviceMs.queue),
      promised(sla.sqs),
    ],
  }),

  notifications: () => ({
    // A managed service: past its publishing quota it turns messages away.
    model: {
      kind: 'limit',
      serviceMs: serviceMs.notifications.value,
      spread: 0.3,
      readRps: sns.publishPerS.value,
      writeRps: 0,
    },
    charges: [
      {
        kind: 'request',
        what: 'Messages published',
        side: 'read',
        tiers: sns.publishTiers,
        per: 1_000_000,
        units: 1,
        source: sns.source,
        estimate: false,
      },
      // The load run counts these copies as writes.
      {
        kind: 'request',
        what: 'Copies sent to your servers',
        side: 'write',
        tiers: sns.httpTiers,
        per: 1_000_000,
        units: 1,
        source: sns.source,
        estimate: false,
      },
    ],
    promise: sla.sns,
    numbers: [
      numbered('Price per million messages published', official(sns.publishTiers[0]!.usd, sns.source), usd),
      numbered('Price per million copies to your servers', official(sns.httpTiers[0]!.usd, sns.source), usd),
      numbered('Copies to queues and functions', official(0, sns.source), () => 'free'),
      numbered('Messages published a second, at most', sns.publishPerS),
      numbered('Listeners for one topic, at most', sns.subscriptions),
      numbered('Largest message', sns.maxMessageKb, (n) => `${count(n)} KB`),
      took(serviceMs.notifications),
      promised(sla.sns),
    ],
  }),

  stream: (values) => {
    const typeName = values.brokerType as keyof typeof mskBrokers
    const broker = mskBrokers[typeName]
    const brokers = values.brokers as number
    const partitions = values.partitions as number
    const perBroker = msk.eventsPerBroker[typeName]
    // One copy in each zone, and there are at most three.
    const copies = Math.min(msk.copies.value, brokers)

    return {
      model: {
        kind: 'stream',
        partitions,
        // Every event is written once for each copy.
        rps: (brokers * perBroker.value) / copies,
        serviceMs: serviceMs.stream.value,
        spread: 0.3,
      },
      charges: [
        { kind: 'hourly', what: `${typeName} brokers`, units: brokers, usdPerHour: broker.hourlyUsd },
        {
          kind: 'storage',
          what: 'Disks for the events',
          gb: brokers * (values.diskGb as number),
          usdPerGbMonth: msk.storageUsdPerGbMonth,
        },
      ],
      promise: sla.msk,
      numbers: [
        numbered('Price per broker hour', broker.hourlyUsd, usd),
        numbered('Price per GB of disk a month', msk.storageUsdPerGbMonth, usd),
        numbered('Events each broker takes a second', perBroker),
        numbered('Copies of every event', msk.copies, () => `${copies}`),
        numbered('Partitions a broker can hold', broker.partitions),
        numbered('Partitions of a new topic', msk.defaultPartitions),
        numbered('Brokers in one cluster, at most', msk.maxBrokers),
        took(serviceMs.stream),
        promised(sla.msk),
      ],
    }
  },

  // Another company's service: nothing of yours to size, and no price of AWS's.
  payment: (values) => {
    const answerMs = values.answerMs as number
    const limit = values.rateLimit as number
    const share = (percent: unknown) => (percent as number) / 100
    return {
      model: {
        kind: 'pool',
        instances: 1,
        // Enough in hand at once that the limit is what gives out first.
        servers: Math.max(10_000, Math.ceil((2 * limit * answerMs) / 1000)),
        serviceMs: answerMs,
        spread: 0.3,
        queueMax: assumed.queueLength.value,
        memoryItems: 0,
        maxRps: limit,
        failShare: share(values.errorPct),
        declineShare: share(values.declinePct),
        lostShare: share(values.lostPct),
      },
      charges: [],
      promise: null,
      numbers: [
        took(serviceMs.payment),
        numbered('Payments a second it takes', assumed.paymentsPerS),
      ],
    }
  },

  'email-sms': () => ({
    model: pool('email-sms', 10_000, 0.3, { queueMax: 10_000 }),
    charges: [],
    promise: null,
    numbers: [took(serviceMs['email-sms'])],
  }),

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
