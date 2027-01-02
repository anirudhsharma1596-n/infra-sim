// AWS limits, prices and promises, for US East (N. Virginia), on demand, without
// any free tier. Prices are in US dollars. Anything AWS doesn't publish, or that
// couldn't be read on its own pages, is marked as an estimate.
import type { Tier } from '../../engine/cost/cost.ts'
import { guess, near, official, type Fact } from './types.ts'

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
  rdsPrices: `${PRICES}/AmazonRDS/current/us-east-1/index.json`,
  rdsLimits: `${DOCS}/AmazonRDS/latest/UserGuide/CHAP_Limits.html`,
  rdsFailover: `${DOCS}/AmazonRDS/latest/UserGuide/Concepts.MultiAZ.Failover.html`,
  ebsPrices: `${SITE}/ebs/pricing/`,
  lambdaPrices: `${PRICES}/AWSLambda/current/us-east-1/index.json`,
  lambdaLimits: `${DOCS}/lambda/latest/dg/gettingstarted-limits.html`,
  lambdaMemory: `${DOCS}/lambda/latest/dg/configuration-memory.html`,
  embedPrices: `${PRICES}/AmazonBedrock/current/us-east-1/index.json`,
  embedModel: `${DOCS}/bedrock/latest/userguide/titan-embedding-models.html`,
  mskPrices: `${PRICES}/AmazonMSK/current/us-east-1/index.json`,
  mskPartitions: `${DOCS}/msk/latest/developerguide/bestpractices.html`,
  mskLimits: `${DOCS}/msk/latest/developerguide/limits.html`,
  mskDefaults: `${DOCS}/msk/latest/developerguide/msk-default-configuration.html`,
  snsPrices: `${PRICES}/AmazonSNS/current/us-east-1/index.json`,
  snsLimits: `${DOCS}/general/latest/gr/sns.html`,
  snsMessages: `${DOCS}/sns/latest/api/API_Publish.html`,
  sqsPrices: `${PRICES}/AWSQueueService/current/us-east-1/index.json`,
  sqsRequests: `${SITE}/sqs/pricing/`,
  sqsMessages: `${DOCS}/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-messages.html`,
  sqsQueues: `${DOCS}/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-queues.html`,
  socketLimits: `${DOCS}/apigateway/latest/developerguide/apigateway-execution-service-websocket-limits-table.html`,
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

const rdsType = (vcpu: number, memoryGiB: number, hourlyUsd: number, standbyHourlyUsd: number) => ({
  vcpu: official(vcpu, url.rdsPrices),
  memoryGiB: official(memoryGiB, url.rdsPrices),
  hourlyUsd: official(hourlyUsd, url.rdsPrices, 'One zone'),
  /** The primary and its standby together. */
  standbyHourlyUsd: official(standbyHourlyUsd, url.rdsPrices, 'Multi-AZ, one standby'),
})

/** RDS for PostgreSQL. */
export const rds = {
  types: {
    'db.t4g.medium': rdsType(2, 4, 0.065, 0.129),
    'db.m7g.large': rdsType(2, 8, 0.168, 0.337),
    'db.m7g.xlarge': rdsType(4, 16, 0.337, 0.674),
    'db.r7g.large': rdsType(2, 16, 0.239, 0.478),
    'db.r7g.xlarge': rdsType(4, 32, 0.478, 0.956),
  },
  storageUsdPerGbMonth: official(0.115, url.rdsPrices, 'gp3, one zone'),
  standbyStorageUsdPerGbMonth: official(0.23, url.rdsPrices, 'gp3, Multi-AZ'),
  /** Memory divided by this is how many connections are allowed by default. */
  bytesPerConnection: official(9_531_392, url.rdsLimits),
  maxConnections: official(5000, url.rdsLimits),
  maxReplicas: official(15, url.rdsLimits),
  failoverS: near(90, url.rdsFailover, 'AWS says “typically 60–120 seconds”'),
}

/** Disks for the databases you run yourself, per GB stored. */
export const ebs = {
  gp3UsdPerGbMonth: near(
    0.08,
    url.ebsPrices,
    'AWS’s examples on that page use this rate without naming a region',
  ),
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

/** Amazon Titan Text Embeddings V2. */
export const embeddings = {
  longestVector: official(1024, url.embedModel),
  // The price list gives $0.00002 for 1,000 tokens.
  inputUsdPerMillion: official(0.02, url.embedPrices),
  requestsPerMinute: near(
    6000,
    url.bedrockLimits,
    'Quotas vary by account and may have changed',
  ),
}

/** x86 functions. */
export const lambda = {
  usdPerMillionRequests: official(0.2, url.lambdaPrices),
  /** By the GB-second, getting cheaper over the month. */
  gbSecondTiers: tiers([6_000_000_000, 0.0000166667], [15_000_000_000, 0.000015], [null, 0.0000133334]),
  source: url.lambdaPrices,
  concurrency: official(1000, url.lambdaLimits, 'For a whole region; new accounts start lower'),
  minMemoryMb: official(128, url.lambdaLimits),
  maxMemoryMb: official(10_240, url.lambdaLimits),
  mbPerVcpu: official(1769, url.lambdaMemory),
  maxTimeoutS: official(1800, url.lambdaLimits),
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

/** Standard queues. */
export const sqs = {
  /** Per million requests, getting cheaper over the month. */
  tiers: tiers([100e9, 0.4], [200e9, 0.3], [null, 0.24]),
  source: url.sqsPrices,
  /** Each message is sent, received and deleted, and each of those is a request. */
  requestsPerMessage: official(3, url.sqsRequests, 'One each to send, receive and delete'),
  maxMessageKb: official(1024, url.sqsMessages),
  keptDays: official(4, url.sqsMessages, 'Up to 14 if set'),
  visibilityS: official(30, url.sqsMessages, 'A message not deleted in this time is given out again'),
  inFlight: official(120_000, url.sqsQueues, 'Approximate: messages taken but not yet deleted'),
}

/** Standard topics. */
export const sns = {
  /** Per million messages published. */
  publishTiers: tiers([null, 0.5]),
  /** Per million copies sent to your own servers. Copies to SQS and Lambda are free. */
  httpTiers: tiers([null, 0.6]),
  source: url.snsPrices,
  publishPerS: official(30_000, url.snsLimits, 'A quota for the whole account, which can be raised'),
  subscriptions: official(12_500_000, url.snsLimits, 'For each topic'),
  maxMessageKb: official(256, url.snsMessages, 'Up to 1,024 if the topic allows it'),
}

/** A fact read the day after the others. */
const later = (value: number, source: string, note?: string): Fact => ({
  ...official(value, source, note),
  checkedOn: '2027-01-02',
})

/** Standard brokers. */
const broker = (vcpu: number, memoryGiB: number, hourlyUsd: number, partitions: number) => ({
  vcpu: later(vcpu, url.mskPrices),
  memoryGiB: later(memoryGiB, url.mskPrices),
  hourlyUsd: later(hourlyUsd, url.mskPrices),
  partitions: later(partitions, url.mskPartitions, 'Recommended, counting every copy'),
})

export const mskBrokers = {
  'kafka.t3.small': broker(2, 2, 0.0456, 300),
  'kafka.m5.large': broker(2, 8, 0.21, 1000),
  'kafka.m7g.large': broker(2, 8, 0.204, 1000),
  'kafka.m7g.xlarge': broker(4, 16, 0.408, 1000),
}

export const msk = {
  /** Provisioned storage on the brokers. Copying between brokers is free. */
  storageUsdPerGbMonth: later(0.1, url.mskPrices),
  defaultPartitions: later(1, url.mskDefaults, 'num.partitions'),
  copies: later(3, url.mskDefaults, 'With brokers in 3 zones, and 2 with 2'),
  maxBrokers: later(60, url.mskLimits, '30 for clusters run by ZooKeeper'),
  /**
   * Events a broker takes in a second, its copies of others' included. AWS
   * gives no figure for Standard brokers.
   */
  eventsPerBroker: {
    'kafka.t3.small': guess(3_000),
    'kafka.m5.large': guess(15_000),
    'kafka.m7g.large': guess(20_000),
    'kafka.m7g.xlarge': guess(40_000),
  },
}

/** API Gateway's WebSocket API. */
export const socket = {
  /** Per million messages, in or out. A message over 32 KB counts more than once. */
  messageTiers: tiers([1e9, 1], [null, 0.8]),
  source: url.apiPrices,
  usdPerMillionMinutes: later(0.25, url.apiPrices),
  rps: later(10_000, url.apiLimits, 'A quota for the whole account, which can be raised'),
  connectsPerS: later(500, url.socketLimits, 'A quota for the whole account, which can be raised'),
  maxHours: later(2, url.socketLimits),
  idleMinutes: later(10, url.socketLimits),
  maxMessageKb: later(128, url.socketLimits),
}

/** The share of each month AWS promises a service is up, before it owes credit. */
export const sla = {
  ec2OneZone: official(0.995, `${SITE}/compute/sla/`, 'One instance'),
  ec2TwoZones: official(0.9999, `${SITE}/compute/sla/`, 'Instances in two or more zones'),
  dynamo: official(0.9999, `${SITE}/dynamodb/sla/`),
  rdsOneZone: official(0.995, `${SITE}/rds/sla/`, 'One instance'),
  rdsTwoZones: official(0.9995, `${SITE}/rds/sla/`, 'With a standby in a second zone'),
  s3Standard: official(0.999, `${SITE}/s3/sla/`),
  s3StandardIa: official(0.99, `${SITE}/s3/sla/`),
  cloudfront: official(0.999, `${SITE}/cloudfront/sla/`),
  apiGateway: official(0.9995, `${SITE}/api-gateway/sla/`),
  cacheOneZone: official(0.995, `${SITE}/elasticache/sla/`),
  cacheMultiZone: official(0.9999, `${SITE}/elasticache/sla/`),
  bedrock: official(0.999, `${SITE}/bedrock/sla/`),
  lambda: official(0.9995, `${SITE}/lambda/sla/`),
  alb: official(0.9999, `${SITE}/elasticloadbalancing/sla/`),
  nat: official(0.999, `${SITE}/vpc/sla/`),
  sqs: official(0.999, `${SITE}/messaging/sla/`),
  sns: official(0.999, `${SITE}/messaging/sla/`),
  // The page starts giving credit below this, without stating it as the promise.
  msk: {
    ...near(0.999, `${SITE}/msk/sla/`, 'Credit is owed below this, for brokers in two or more zones'),
    checkedOn: '2027-01-02',
  },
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
  /** What a payment company takes, and how many it has in hand at once. */
  paymentsPerS: guess(5000),
  /** In two zones, so that losing one doesn't stop it. */
  limiterServers: guess(2),
  queueLength: guess(1000),
  serverStartS: guess(180),
  /** For counting the tokens in a chat. */
  charsPerToken: guess(4),
  scaleAtBusy: guess(0.7),
  appQueue: guess(500),
  cdnMemoryItems: guess(2000),
  tokensIn: guess(500),
  tokensOut: guess(200),
  databaseStorageGb: guess(10),
  videoStorageGb: guess(1000),
  requestsPerConnection: guess(10),
  natKbPerCall: guess(4),
  dbAtOncePerVcpu: guess(4),
  postgresWriteMs: guess(10),
  mongodbWriteMs: guess(8),
  cassandraWriteMs: guess(3),
  /** Waiting for a second server to confirm a write. */
  replicationMs: guess(2),
  databaseQueue: guess(500),
  /** Tokens in one text that is embedded. */
  embedTokens: guess(50),
  /** The passage kept beside each vector. */
  passageBytes: guess(2000),
  /** The share of a database's memory its index can stay in. */
  indexMemoryShare: guess(0.6),
  /** How much slower a search is when it has to read the disk. */
  diskSearchSlowdown: guess(10),
  vectorWriteMs: guess(20),
}
