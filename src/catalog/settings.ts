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
} from './facts/aws.ts'
import { serviceMs } from './facts/latency.ts'
import type { ComponentType } from './types.ts'

export type Values = Record<string, number | string | boolean>

export type ParamDef = { key: string; label: string; help?: string } & (
  | {
      kind: 'number'
      /** A number, or worked out from the settings listed before this one. */
      default: number | ((values: Values) => number)
      min: number
      max: number
      integer?: boolean
      unit?: string
    }
  | { kind: 'choice'; default: string; options: { value: string; label: string }[] }
  | { kind: 'toggle'; default: boolean }
)

const choices = (...values: string[]) => values.map((value) => ({ value, label: value }))

const zones: ParamDef = {
  key: 'zones',
  label: 'Availability zones',
  kind: 'choice',
  default: '1',
  options: choices('1', '2', '3'),
  help: 'Spreading over zones keeps some running when a zone fails.',
}

export const settings: Record<ComponentType, ParamDef[]> = {
  users: [],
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
    {
      key: 'storedGb',
      label: 'Stored data',
      kind: 'number',
      default: assumed.databaseStorageGb.value,
      min: 0,
      max: 100_000,
      unit: 'GB',
    },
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
      help: 'The way out from a private subnet, for example to the AI model.',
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
