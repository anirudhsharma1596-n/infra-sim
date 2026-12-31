// AWS limits, prices and promises, for US East (N. Virginia), on demand, without
// any free tier. Prices are in US dollars. Anything AWS doesn't publish, or that
// couldn't be read on its own pages, is marked as an estimate.
import type { Tier } from '../../engine/cost/cost.ts'
import { guess, near, official } from './types.ts'

const PRICES = 'https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws'
const DOCS = 'https://docs.aws.amazon.com'
const SITE = 'https://aws.amazon.com'

const url = {
  t3: `${SITE}/ec2/instance-types/t3/`,
  c5: `${SITE}/ec2/instance-types/c5/`,
  ec2Prices:
    'https://b0.p.awsstatic.com/pricing/2.0/meteredUnitMaps/ec2/USD/current/ec2-ondemand-without-sec-sel/US%20East%20(N.%20Virginia)/Linux/index.json',
  cachePrices: `${PRICES}/AmazonElastiCache/current/us-east-1/index.csv`,
  cacheNodes: `${DOCS}/AmazonElastiCache/latest/dg/CacheNodes.SupportedTypes.html`,
  cacheFailover: `${DOCS}/AmazonElastiCache/latest/dg/AutoFailover.html`,
  dynamoPrices: `${PRICES}/AmazonDynamoDB/current/us-east-1/index.json`,
  dynamoUnits: `${DOCS}/amazondynamodb/latest/developerguide/read-write-operations.html`,
  dynamoOnDemand: `${DOCS}/amazondynamodb/latest/developerguide/on-demand-capacity-mode.html`,
  s3Prices: `${PRICES}/AmazonS3/current/us-east-1/index.json`,
  s3Speed: `${DOCS}/AmazonS3/latest/userguide/optimizing-performance.html`,
  apiPrices: `${PRICES}/AmazonApiGateway/current/us-east-1/index.json`,
  apiLimits: `${DOCS}/apigateway/latest/developerguide/limits.html`,
  restLimits: `${DOCS}/apigateway/latest/developerguide/api-gateway-execution-service-limits-table.html`,
  httpLimits: `${DOCS}/apigateway/latest/developerguide/http-api-quotas.html`,
  cdnPrices: `${SITE}/cloudfront/pricing/pay-as-you-go/`,
  cdnLimits: `${DOCS}/AmazonCloudFront/latest/DeveloperGuide/cloudfront-limits.html`,
  cdnTtl: `${DOCS}/AmazonCloudFront/latest/DeveloperGuide/Expiration.html`,
  bedrockPrices: `${PRICES}/AmazonBedrockFoundationModels/current/us-east-1/index.json`,
  bedrockLimits: `${DOCS}/general/latest/gr/bedrock.html`,
  elbPrices: `${PRICES}/AWSELB/current/us-east-1/index.json`,
  lcu: `${SITE}/elasticloadbalancing/pricing/`,
  healthChecks: `${DOCS}/elasticloadbalancing/latest/application/target-group-health-checks.html`,
  vpcPrices: `${SITE}/vpc/pricing/`,
  transferPrices: `${PRICES}/AWSDataTransfer/current/us-east-1/index.json`,
}

const instance = (
  vcpu: number,
  memoryGiB: number,
  hourlyUsd: number,
  specs: string,
  price = specs,
) => ({
  vcpu: official(vcpu, specs),
  memoryGiB: official(memoryGiB, specs),
  hourlyUsd: official(hourlyUsd, price),
})

export const ec2Types = {
  't3.small': instance(2, 2, 0.0209, url.t3),
  't3.medium': instance(2, 4, 0.0418, url.t3),
  't3.large': instance(2, 8, 0.0835, url.t3),
  'c5.xlarge': instance(4, 8, 0.17, url.c5, url.ec2Prices),
}

const node = (memoryGiB: number, hourlyUsd: number) => ({
  memoryGiB: official(memoryGiB, url.cacheNodes),
  hourlyUsd: official(hourlyUsd, url.cachePrices, 'Redis OSS'),
})

export const cacheTypes = {
  'cache.t4g.micro': node(0.5, 0.016),
  'cache.t4g.small': node(1.37, 0.032),
  'cache.t4g.medium': node(3.09, 0.065),
  'cache.m7g.large': node(6.38, 0.158),
  'cache.r7g.large': node(13.07, 0.219),
}

export const cacheFailoverS = near(5, url.cacheFailover, 'AWS says “just a few seconds”')

export const dynamo = {
  readUsdPerMillion: official(0.125, url.dynamoPrices),
  writeUsdPerMillion: official(0.625, url.dynamoPrices),
  rcuUsdPerHour: official(0.00013, url.dynamoPrices),
  wcuUsdPerHour: official(0.00065, url.dynamoPrices),
  storageUsdPerGbMonth: official(0.25, url.dynamoPrices),
  readUnitKb: official(4, url.dynamoUnits),
  writeUnitKb: official(1, url.dynamoUnits),
  eventualReadUnits: official(0.5, url.dynamoUnits),
  onDemandReads: official(12_000, url.dynamoOnDemand, 'What a new on-demand table can serve'),
  onDemandWrites: official(4000, url.dynamoOnDemand, 'What a new on-demand table can serve'),
}

export const s3 = {
  getRps: official(11_000, url.s3Speed, 'Per prefix'),
  putRps: official(3500, url.s3Speed, 'Per prefix'),
  classes: {
    standard: {
      storageUsdPerGbMonth: official(0.023, url.s3Prices, 'First 50 TB'),
      getUsdPerThousand: official(0.0004, url.s3Prices),
      retrievalUsdPerGb: official(0, url.s3Prices),
    },
    'standard-ia': {
      storageUsdPerGbMonth: official(0.0125, url.s3Prices),
      getUsdPerThousand: official(0.001, url.s3Prices),
      retrievalUsdPerGb: official(0.01, url.s3Prices),
    },
  },
}

const TB = 1024
const tiers = (...steps: [number | null, number][]): Tier[] =>
  steps.map(([upTo, usd]) => ({ upTo, usd }))

export const api = {
  types: {
    rest: {
      /** Per million requests. */
      tiers: tiers([333e6, 3.5], [1e9, 2.8], [20e9, 2.38], [null, 1.51]),
      source: url.apiPrices,
      timeoutS: official(29, url.restLimits, 'Can be raised'),
    },
    http: {
      tiers: tiers([300e6, 1], [null, 0.9]),
      source: url.apiPrices,
      timeoutS: official(30, url.httpLimits),
    },
  },
  rps: official(10_000, url.apiLimits, 'Per account, and can be raised'),
  burst: official(5000, url.apiLimits),
}

export const cloudfront = {
  /** Per GB sent to users. */
  outTiers: tiers(
    [10 * TB, 0.085],
    [50 * TB, 0.08],
    [150 * TB, 0.06],
    [500 * TB, 0.04],
    [1024 * TB, 0.03],
    [5 * 1024 * TB, 0.025],
    [null, 0.02],
  ),
  source: url.cdnPrices,
  usdPerTenThousand: official(0.01, url.cdnPrices),
  rps: official(250_000, url.cdnLimits, 'Per distribution, and can be raised'),
  ttlS: official(86_400, url.cdnTtl),
}

/** Data sent to the internet from EC2, a load balancer or API Gateway, per GB. */
export const transfer = {
  outTiers: tiers([10 * TB, 0.09], [50 * TB, 0.085], [150 * TB, 0.07], [null, 0.05]),
  source: url.transferPrices,
}

const model = (input: number, output: number) => ({
  inputUsdPerMillion: official(input, url.bedrockPrices),
  outputUsdPerMillion: official(output, url.bedrockPrices),
})

export const bedrock = {
  models: {
    'haiku-5.5': model(0.11, 0.55),
    'haiku-4.5': model(1.1, 5.5),
  },
  requestsPerMinute: near(
    60_000,
    url.bedrockLimits,
    'Quotas vary by account. AWS lists 10,000 a minute for Haiku 4.5 across regions',
  ),
}

export const alb = {
  usdPerHour: official(0.0225, url.elbPrices),
  usdPerLcuHour: official(0.008, url.elbPrices),
  lcuNewConnectionsPerS: official(25, url.lcu),
  lcuGbPerHour: official(1, url.lcu),
  healthIntervalS: official(30, url.healthChecks),
  unhealthyThreshold: official(2, url.healthChecks),
  healthyThreshold: official(5, url.healthChecks),
}

export const nat = {
  usdPerHour: near(0.045, url.vpcPrices, 'AWS’s example on that page is for Ohio'),
  usdPerGb: near(0.045, url.vpcPrices, 'AWS’s example on that page is for Ohio'),
}

/** The share of each month AWS promises a service is up, before it owes credit. */
export const sla = {
  ec2OneZone: official(0.995, `${SITE}/compute/sla/`, 'One instance'),
  ec2TwoZones: official(0.9999, `${SITE}/compute/sla/`, 'Instances in two or more zones'),
  dynamo: official(0.9999, `${SITE}/dynamodb/sla/`),
  s3Standard: official(0.999, `${SITE}/s3/sla/`),
  s3StandardIa: official(0.99, `${SITE}/s3/sla/`),
  cloudfront: official(0.999, `${SITE}/cloudfront/sla/`),
  apiGateway: official(0.9995, `${SITE}/api-gateway/sla/`),
  cacheOneZone: official(0.995, `${SITE}/elasticache/sla/`),
  cacheMultiZone: official(0.9999, `${SITE}/elasticache/sla/`),
  bedrock: official(0.999, `${SITE}/bedrock/sla/`),
  alb: official(0.9999, `${SITE}/elasticloadbalancing/sla/`),
  nat: official(0.999, `${SITE}/vpc/sla/`),
}

/** Sizes AWS doesn't publish, chosen for the exercise. */
export const assumed = {
  requestsPerVcpu: guess(8),
  memoryItemsPerGiB: guess(2500),
  cacheItemsPerGiB: guess(200_000),
  cacheAtOnce: guess(100),
  gatewayAtOnce: guess(200),
  cdnAtOnce: guess(1000),
  storageAtOnce: guess(500),
  balancerAtOnce: guess(10_000),
  queueLength: guess(1000),
  serverStartS: guess(180),
  scaleAtBusy: guess(0.7),
  appQueue: guess(500),
  cdnMemoryItems: guess(2000),
  tokensIn: guess(500),
  tokensOut: guess(200),
  databaseStorageGb: guess(10),
  videoStorageGb: guess(1000),
  requestsPerConnection: guess(10),
  natKbPerCall: guess(4),
}
