// What a learner can set on each component. AWS only for now: Azure's settings
// come with milestone 5.
import {
  bedrock,
  cacheTypes,
  cloudfront,
  alb,
  api,
  dynamo,
  ec2Types,
  assumed,
  embeddings,
  lambda,
  mskBrokers,
  rds,
} from './facts/aws.ts'
import { serviceMs } from './facts/latency.ts'
import { limiterTypes } from './rateLimiter.ts'
import type { ComponentType } from './types.ts'

export type Values = Record<string, number | string | boolean>

export type ParamDef = {
  key: string
  label: string
  help?: string
  /** Shown only when this says so. Left out, it always is. */
  when?: (values: Values) => boolean
} & (
  | {
      kind: 'number'
      /** A number, or worked out from the settings listed before this one. */
      default: number | ((values: Values) => number)
      min: number
      max: number
      integer?: boolean
      unit?: string
    }
  | { kind: 'choice'; default: string; options: { value: string; label: string; help?: string }[] }
  | { kind: 'toggle'; default: boolean }
)

const choices = (...values: string[]) => values.map((value) => ({ value, label: value }))

const sized = (types: Record<string, { vcpu: { value: number }; memoryGiB: { value: number } }>) =>
  Object.entries(types).map(([value, type]) => ({
    value,
    label: `${value} (${type.vcpu.value} vCPU, ${type.memoryGiB.value} GiB)`,
  }))

const count = (key: string, label: string, value: number, min: number, max: number): ParamDef => ({
  key,
  label,
  kind: 'number',
  default: value,
  min,
  max,
  integer: true,
})

const storedGb: ParamDef = {
  key: 'storedGb',
  label: 'Stored data',
  kind: 'number',
  default: assumed.databaseStorageGb.value,
  min: 0,
  max: 100_000,
  unit: 'GB',
}

const serverType: ParamDef = {
  key: 'instanceType',
  label: 'Server type',
  kind: 'choice',
  default: 't3.medium',
  options: sized(ec2Types),
}

const consistencyLevel = (key: string, label: string): ParamDef => ({
  key,
  label,
  kind: 'choice',
  default: 'quorum',
  options: [
    { value: 'one', label: 'ONE' },
    { value: 'quorum', label: 'QUORUM' },
    { value: 'all', label: 'ALL' },
  ],
  help: 'How many copies must answer. QUORUM is more than half.',
})

const zones: ParamDef = {
  key: 'zones',
  label: 'Availability zones',
  kind: 'choice',
  default: '1',
  options: choices('1', '2', '3'),
  help: 'Spreading over zones keeps some running when a zone fails.',
}

/** The settings of a Lambda function. */
const onLambda = (timeoutS: number): ParamDef[] => [
  {
    ...count('memoryMb', 'Memory (MB)', 512, lambda.minMemoryMb.value, lambda.maxMemoryMb.value),
    help: 'More memory brings more CPU, so your own code runs faster. You pay for memory × time.',
  },
  {
    ...count('timeoutS', 'Time limit (s)', timeoutS, 1, lambda.maxTimeoutS.value),
    help: 'A run that takes longer is stopped. Time spent waiting counts.',
  },
  {
    ...count('concurrency', 'Most running at once', lambda.concurrency.value, 1, 1_000_000),
    help: 'Requests beyond this are turned away.',
  },
]

/** Ways to make a step of an Agent Loop fail, to see what the loop does. */
const failing: ParamDef[] = [
  {
    ...count('failsFirst', 'Times it fails first', 0, 0, 5),
    help: 'In each request, this many calls to it fail before one works. A script, so it happens every time.',
  },
  {
    ...count('failPct', 'Calls that fail (%)', 0, 0, 100),
    help: 'By chance, which matters in load tests. The same design fails the same way each run.',
  },
]

/** The settings a loop's own panel shows, above its steps. */
export const loopChoices: readonly string[] = ['mode', 'maxTurns', 'maxRounds']

/** An Agent Loop: who picks the next step, and the function it runs on. */
const loopSettings: ParamDef[] = [
  {
    key: 'mode',
    label: 'Who picks the next step',
    kind: 'choice',
    default: 'sequential',
    options: [
      {
        value: 'sequential',
        label: 'Your numbers',
        help: 'The same boxes in the same order, every time.',
      },
      {
        value: 'dynamic',
        label: 'The model',
        help: 'Its LLM picks a box, sees what came back and picks again, until it answers.',
      },
    ],
  },
  {
    ...count('maxTurns', 'Most turns', 5, 1, 50),
    help: 'How many times the model may be asked. With no answer by then, the request fails.',
    when: (values) => values.mode === 'dynamic',
  },
  {
    ...count('maxRounds', 'Most rounds', 3, 1, 10),
    help: 'How many times the loop may run for its check to pass. With no pass by then, the request fails.',
  },
  ...onLambda(30),
]

/** A tool: what kind it is, how long its work takes, and the function it runs on. */
const toolSettings: ParamDef[] = [
  {
    key: 'kind',
    label: 'Kind',
    kind: 'choice',
    default: 'function',
    options: [
      {
        value: 'function',
        label: 'Function',
        help: 'Your own code. Calling an API or an SDK happens inside it.',
      },
      {
        value: 'mcp',
        label: 'MCP server',
        help: 'A tool offered by a separate server. Here it still runs as the code in this box.',
      },
      {
        value: 'agent',
        label: 'Another agent',
        help: 'An agent used as a tool. Here it still runs as the code in this box.',
      },
    ],
  },
  {
    key: 'workMs',
    label: 'Time the work takes',
    unit: 'ms',
    kind: 'number',
    default: 0,
    min: 0,
    max: lambda.maxTimeoutS.value * 1000,
    integer: true,
    help: 'Added to your code’s own time on every call, such as making a PDF or waiting for an API.',
  },
  ...failing,
  ...onLambda(10),
]

export const settings: Record<ComponentType, ParamDef[]> = {
  users: [],
  algorithm: [
    {
      key: 'items',
      label: 'Items in each call, in the load test',
      kind: 'number',
      default: 1000,
      min: 1,
      max: 1000,
      integer: true,
      help: 'The load test counts the steps your algorithm takes on this many made-up values, and takes each to cost the server about 1 µs (estimate).',
    },
    {
      key: 'keeps',
      label: 'Keeps its data between calls',
      kind: 'toggle',
      default: false,
      help: 'Off: every call starts empty, as a test does. On: each server keeps its own, so two servers don’t see the same data, and a restart loses it.',
    },
  ],
  websocket: [
    {
      key: 'connections',
      label: 'People connected at once',
      kind: 'number',
      default: 10_000,
      min: 0,
      max: 10_000_000,
      integer: true,
      help: 'Each one is paid for by the minute. It doesn’t change how many messages are sent.',
    },
    {
      key: 'rateLimit',
      label: 'Messages a second allowed',
      kind: 'number',
      default: 10_000,
      min: 1,
      max: 1_000_000,
      integer: true,
      help: 'In and out together. This is a quota for the whole account, which AWS can raise.',
    },
  ],
  'api-gateway': [
    {
      key: 'apiType',
      label: 'API type',
      kind: 'choice',
      default: 'http',
      options: [
        { value: 'http', label: 'HTTP API' },
        { value: 'rest', label: 'REST API' },
      ],
      help: 'HTTP APIs cost less. REST APIs do more, none of which this exercise uses.',
    },
    {
      key: 'rateLimit',
      label: 'Rate limit',
      kind: 'number',
      default: api.rps.value,
      min: 1,
      max: 100_000,
      integer: true,
      unit: 'requests/s',
      help: 'Requests over this are turned away with 429.',
    },
    {
      key: 'timeoutS',
      label: 'Timeout',
      kind: 'number',
      default: (values) => api.types[values.apiType as 'http' | 'rest'].timeoutS.value,
      min: 0.05,
      max: 30,
      unit: 's',
      help: 'A request that takes longer behind the gateway fails.',
    },
  ],
  cdn: [
    {
      key: 'ttlS',
      label: 'TTL',
      kind: 'number',
      default: cloudfront.ttlS.value,
      min: 0,
      max: 31_536_000,
      integer: true,
      unit: 's',
      help: 'The longest the CDN keeps a copy before asking again. 0 turns caching off.',
    },
  ],
  'circuit-breaker': [
    {
      key: 'failPct',
      label: 'Opens when this many fail',
      kind: 'number',
      default: 50,
      min: 1,
      max: 100,
      integer: true,
      unit: '%',
      help: 'Of the calls it let through in one second. A failure is an answer of 500 or more, or 429. A declined card is not one.',
    },
    {
      key: 'openS',
      label: 'Stays open for',
      kind: 'number',
      default: 10,
      min: 1,
      max: 300,
      integer: true,
      unit: 's',
    },
    {
      key: 'probes',
      label: 'Then tries',
      kind: 'number',
      default: 5,
      min: 1,
      max: 1000,
      integer: true,
      unit: 'calls/s',
      help: 'What it lets through to see whether things work again.',
    },
  ],
  'rate-limiter': [
    {
      key: 'algorithm',
      label: 'Type',
      kind: 'choice',
      default: 'token-bucket',
      options: [...limiterTypes],
    },
    {
      key: 'limitRps',
      label: 'Limit',
      kind: 'number',
      default: 1000,
      min: 1,
      max: 1_000_000,
      integer: true,
      unit: 'requests/s',
    },
    {
      key: 'windowS',
      label: 'Window',
      kind: 'number',
      default: 10,
      min: 2,
      max: 60,
      integer: true,
      unit: 's',
      help: 'A window lets through the limit × its length. Whole seconds, as the load test moves a second at a time.',
      when: (values) => values.algorithm === 'fixed-window' || values.algorithm === 'sliding-window',
    },
    {
      key: 'bucketSize',
      label: 'Tokens it can save up',
      kind: 'number',
      default: 2000,
      min: 0,
      max: 10_000_000,
      integer: true,
      help: 'How big a burst gets through on top of the limit.',
      when: (values) => values.algorithm === 'token-bucket',
    },
    {
      key: 'queueSize',
      label: 'Requests that can wait in line',
      kind: 'number',
      default: 2000,
      min: 0,
      max: 10_000_000,
      integer: true,
      help: 'More waiting means fewer refused and longer answers.',
      when: (values) => values.algorithm === 'leaky-bucket',
    },
  ],
  'load-balancer': [
    {
      key: 'algorithm',
      label: 'Algorithm',
      kind: 'choice',
      default: 'round-robin',
      options: [
        { value: 'round-robin', label: 'Round robin' },
        { value: 'least-outstanding', label: 'Least outstanding requests' },
      ],
      help: 'Round robin takes turns. Least outstanding picks the server with the fewest requests in progress.',
    },
    {
      key: 'healthIntervalS',
      label: 'Health check every',
      kind: 'number',
      default: alb.healthIntervalS.value,
      min: 5,
      max: 300,
      integer: true,
      unit: 's',
    },
    {
      key: 'unhealthyThreshold',
      label: 'Failed checks to leave a server out',
      kind: 'number',
      default: alb.unhealthyThreshold.value,
      min: 2,
      max: 10,
      integer: true,
    },
  ],
  'app-server': [
    {
      key: 'instanceType',
      label: 'Instance type',
      kind: 'choice',
      default: 't3.medium',
      options: Object.entries(ec2Types).map(([value, type]) => ({
        value,
        label: `${value} (${type.vcpu.value} vCPU, ${type.memoryGiB.value} GiB)`,
      })),
    },
    {
      key: 'instances',
      label: 'Instances',
      kind: 'number',
      default: 2,
      min: 1,
      max: 50,
      integer: true,
    },
    {
      key: 'perInstance',
      label: 'Requests at once per instance',
      kind: 'number',
      default: (values) =>
        ec2Types[values.instanceType as keyof typeof ec2Types].vcpu.value *
        assumed.requestsPerVcpu.value,
      min: 1,
      max: 1000,
      integer: true,
      help: 'How many requests one server works on together.',
    },
    {
      key: 'maxInstances',
      label: 'Auto Scaling maximum',
      kind: 'number',
      default: (values) => values.instances as number,
      min: 1,
      max: 100,
      integer: true,
      help: `Above the instance count, Auto Scaling adds servers when they are busy and replaces a dead one. Each takes about ${assumed.serverStartS.value / 60} minutes (estimate).`,
    },
    zones,
  ],
  cache: [
    {
      key: 'nodeType',
      label: 'Node type',
      kind: 'choice',
      default: 'cache.t4g.micro',
      options: Object.entries(cacheTypes).map(([value, type]) => ({
        value,
        label: `${value} (${type.memoryGiB.value} GiB)`,
      })),
    },
    {
      key: 'replicas',
      label: 'Replicas',
      kind: 'number',
      default: 0,
      min: 0,
      max: 5,
      integer: true,
      help: 'A spare copy takes over when the main node fails.',
    },
    zones,
    {
      key: 'eviction',
      label: 'Eviction',
      kind: 'choice',
      default: 'lru',
      options: [
        { value: 'lru', label: 'Least recently used' },
        { value: 'own', label: 'Your code' },
      ],
      help: 'What to drop when it is full. A load test tries your code on a sample of the keys.',
    },
  ],
  database: [
    {
      key: 'capacityMode',
      label: 'Capacity mode',
      kind: 'choice',
      default: 'provisioned',
      options: [
        { value: 'provisioned', label: 'Provisioned' },
        { value: 'on-demand', label: 'On demand' },
      ],
      help: 'Provisioned: pay for capacity by the hour. On demand: pay for each request.',
    },
    {
      key: 'rcu',
      label: 'Read capacity units',
      kind: 'number',
      default: 1000,
      min: 1,
      max: 100_000,
      integer: true,
      help: 'Used when provisioned.',
    },
    {
      key: 'wcu',
      label: 'Write capacity units',
      kind: 'number',
      default: 500,
      min: 1,
      max: 100_000,
      integer: true,
      help: 'Used when provisioned.',
    },
    {
      key: 'itemKb',
      label: 'Item size',
      kind: 'number',
      default: 1,
      min: 1,
      max: 400,
      integer: true,
      unit: 'KB',
      help: `A read unit covers ${dynamo.readUnitKb.value} KB and a write unit ${dynamo.writeUnitKb.value} KB.`,
    },
    {
      key: 'consistency',
      label: 'Read consistency',
      kind: 'choice',
      default: 'strong',
      options: [
        { value: 'strong', label: 'Strong' },
        { value: 'eventual', label: 'Eventual' },
      ],
      help: 'Eventual reads cost half, and may briefly return old data.',
    },
    storedGb,
  ],
  postgres: [
    {
      key: 'instanceType',
      label: 'Instance type',
      kind: 'choice',
      default: 'db.t4g.medium',
      options: sized(rds.types),
    },
    {
      ...count('replicas', 'Read replicas', 0, 0, rds.maxReplicas.value),
      help: 'They share the reads. Writes still go to the primary.',
    },
    {
      key: 'standby',
      label: 'Standby in a second zone',
      kind: 'toggle',
      default: false,
      help: 'Takes over when the primary fails. Costs about twice as much for the primary.',
    },
    {
      ...count('connections', 'Connections each app server keeps open', 20, 1, 5000),
      help: 'PostgreSQL allows only so many, however many servers ask.',
    },
    storedGb,
  ],
  mongodb: [
    serverType,
    {
      ...count('shards', 'Shards', 1, 1, 12),
      help: 'Each holds part of the keys, by their hash.',
    },
    {
      key: 'copies',
      label: 'Copies of each shard',
      kind: 'choice',
      default: '3',
      options: choices('1', '3', '5', '7'),
      help: 'One primary and its secondaries. Most of them must be up to elect a primary.',
    },
    {
      key: 'writeConcern',
      label: 'Write concern',
      kind: 'choice',
      default: 'majority',
      options: [
        { value: 'majority', label: 'Majority' },
        { value: '1', label: '1 (the primary only)' },
      ],
      help: 'How many copies must have a write before it is confirmed.',
    },
    zones,
    storedGb,
  ],
  cassandra: [
    serverType,
    count('nodes', 'Nodes', 3, 1, 24),
    {
      ...count('copies', 'Copies of each key', 3, 1, 5),
      help: 'Also called the replication factor.',
    },
    consistencyLevel('readLevel', 'Read consistency'),
    consistencyLevel('writeLevel', 'Write consistency'),
    zones,
    storedGb,
  ],
  'object-storage': [
    {
      key: 'storageClass',
      label: 'Storage class',
      kind: 'choice',
      default: 'standard',
      options: [
        { value: 'standard', label: 'Standard' },
        { value: 'standard-ia', label: 'Standard-Infrequent Access' },
      ],
      help: 'Infrequent Access is cheaper to keep and dearer to read.',
    },
    {
      key: 'storedGb',
      label: 'Stored data',
      kind: 'number',
      default: assumed.videoStorageGb.value,
      min: 0,
      max: 1_000_000,
      unit: 'GB',
    },
  ],
  'ai-model': [
    {
      key: 'model',
      label: 'Model',
      kind: 'choice',
      default: 'haiku-5.5',
      options: [
        { value: 'haiku-5.5', label: 'Claude Haiku 5.5' },
        { value: 'haiku-4.5', label: 'Claude Haiku 4.5' },
      ],
    },
    {
      key: 'requestsPerMinute',
      label: 'Rate limit',
      kind: 'number',
      default: bedrock.requestsPerMinute.value,
      min: 1,
      max: 10_000_000,
      integer: true,
      unit: 'requests/min',
    },
    {
      key: 'toolCalls',
      label: 'Tools it asks for before answering',
      kind: 'number',
      default: 1,
      min: 0,
      max: 10,
      integer: true,
      help: 'The model is scripted. It asks for tools with no description in turn, this many times, then answers. Tools with a description are picked by their words, once each; 0 means never. Add each result to the messages with role "tool".',
    },
    {
      key: 'rejects',
      label: 'Times it says no, as a check',
      kind: 'number',
      default: 1,
      min: 0,
      max: 10,
      integer: true,
      help: 'Only for an LLM that is the check of an Agent Loop. The model is scripted and can’t really judge: it says no to this many tries, then yes.',
    },
    ...failing,
    {
      key: 'latencyMs',
      label: 'Time to answer',
      kind: 'number',
      default: serviceMs['ai-model'].value,
      min: 10,
      max: 60_000,
      integer: true,
      unit: 'ms',
    },
    {
      key: 'tokensIn',
      label: 'Tokens sent per request',
      kind: 'number',
      default: assumed.tokensIn.value,
      min: 1,
      max: 100_000,
      integer: true,
    },
    {
      key: 'tokensOut',
      label: 'Tokens returned per request',
      kind: 'number',
      default: assumed.tokensOut.value,
      min: 1,
      max: 100_000,
      integer: true,
    },
  ],
  'embedding-model': [
    {
      key: 'dimensions',
      label: 'Numbers in each vector',
      kind: 'choice',
      default: '1024',
      options: choices('256', '512', '1024'),
      help: 'Longer vectors take more memory in the vector database.',
    },
    {
      ...count('requestsPerMinute', 'Rate limit', embeddings.requestsPerMinute.value, 1, 10_000_000),
      unit: 'requests/min',
    } as ParamDef,
    {
      ...count('latencyMs', 'Time to answer', serviceMs['embedding-model'].value, 1, 60_000),
      unit: 'ms',
    } as ParamDef,
    count('tokens', 'Tokens in each text', assumed.embedTokens.value, 1, 8192),
  ],
  'vector-db': [
    {
      key: 'instanceType',
      label: 'Instance type',
      kind: 'choice',
      default: 'db.t4g.medium',
      options: sized(rds.types),
    },
    {
      ...count('vectors', 'Stored vectors', 100_000, 1, 100_000_000),
      help: 'Each takes room in the index, which has to fit in memory to be quick.',
    },
    {
      ...count('replicas', 'Read replicas', 0, 0, rds.maxReplicas.value),
      help: 'They share the searches. Changes still go to the primary.',
    },
    {
      key: 'standby',
      label: 'Standby in a second zone',
      kind: 'toggle',
      default: false,
      help: 'Takes over when the primary fails. Costs about twice as much for the primary.',
    },
  ],
  agent: [...failing, ...onLambda(30)],
  'agent-loop': loopSettings,
  tool: toolSettings,
  queue: [
    {
      ...count('concurrency', 'Messages handled at once', 10, 1, 10_000),
      help: 'How many the server it points to works on at the same time.',
    } as ParamDef,
  ],
  notifications: [],
  stream: [
    {
      // Kafka's own default, so a topic has one until you ask for more.
      ...count('partitions', 'Partitions', 1, 1, 100),
      help: 'Each box reads this many side by side, one event at a time in each.',
    } as ParamDef,
    count('brokers', 'Brokers', 3, 2, 30),
    {
      key: 'brokerType',
      label: 'Broker type',
      kind: 'choice',
      default: 'kafka.m7g.large',
      options: sized(mskBrokers),
    },
    {
      ...count('diskGb', 'Disk on each broker', 100, 1, 16_384),
      unit: 'GB',
      help: 'Events are kept on it, so they can be read again.',
    } as ParamDef,
  ],
  payment: [
    {
      key: 'answerMs',
      label: 'Time to answer',
      kind: 'number',
      default: serviceMs.payment.value,
      min: 10,
      max: 30_000,
      integer: true,
      unit: 'ms',
      help: 'The default is an estimate.',
    },
    {
      key: 'declinePct',
      label: 'Cards declined',
      kind: 'number',
      default: 0,
      min: 0,
      max: 100,
      unit: '%',
      help: 'The answer is a “no”: 402 { paid: false }. Nothing is taken.',
    },
    {
      key: 'errorPct',
      label: 'Payments that fail',
      kind: 'number',
      default: 0,
      min: 0,
      max: 100,
      unit: '%',
      help: 'It answers 503 and takes nothing.',
    },
    {
      key: 'lostPct',
      label: 'Answers lost',
      kind: 'number',
      default: 0,
      min: 0,
      max: 100,
      unit: '%',
      help: 'The money is taken, but your server gets 504 and can’t tell. Set 100 to see it every time.',
    },
    {
      ...count('rateLimit', 'Payments a second allowed', assumed.paymentsPerS.value, 1, 1_000_000),
      help: 'The rest are turned away. The default is an estimate.',
    } as ParamDef,
  ],
  'email-sms': [],
  'virtual-network': [
    {
      key: 'zones',
      label: 'Availability zones',
      kind: 'choice',
      default: '2',
      options: choices('2', '3'),
      help: 'Servers and caches inside can use no more zones than this.',
    },
    {
      key: 'appSubnet',
      label: 'App servers are in',
      kind: 'choice',
      default: 'public',
      options: [
        { value: 'public', label: 'A public subnet' },
        { value: 'private', label: 'A private subnet' },
      ],
      help: 'In a private subnet they can only be called through a load balancer, and need a way out.',
    },
    {
      key: 'nat',
      label: 'NAT gateways',
      kind: 'choice',
      default: 'none',
      options: [
        { value: 'none', label: 'None' },
        { value: 'one', label: 'One, in zone a' },
        { value: 'per-zone', label: 'One in each zone' },
      ],
      help: 'The way out from a private subnet, for example to the LLM.',
    },
    {
      key: 'endpoints',
      label: 'Gateway endpoints for the database and storage',
      kind: 'toggle',
      default: false,
      help: 'A free private route to DynamoDB and S3, without the NAT gateway.',
    },
  ],
}

function value(param: ParamDef, raw: unknown, sofar: Values): Values[string] {
  if (param.kind === 'toggle') return typeof raw === 'boolean' ? raw : param.default
  if (param.kind === 'choice') {
    return param.options.some((option) => option.value === raw) ? (raw as string) : param.default
  }
  const fallback = typeof param.default === 'function' ? param.default(sofar) : param.default
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback
  const bounded = Math.min(param.max, Math.max(param.min, raw))
  return param.integer ? Math.round(bounded) : bounded
}

/**
 * Every setting of a component. Saved values may come from a file, so anything
 * missing or out of range is replaced.
 */
export function valuesOf(type: ComponentType, raw: Record<string, unknown>): Values {
  const values: Values = {}
  for (const param of settings[type]) values[param.key] = value(param, raw[param.key], values)
  return values
}

/** Whether a component is a Cache whose eviction is the learner's code. */
export const hasOwnPolicy = (node: { type: ComponentType; params: { aws: object } }) =>
  node.type === 'cache' && (node.params.aws as Values).eviction === 'own'
