// What a month would cost at the average request rate: machines by the hour,
// plus requests, storage and data. The catalog says what each component charges
// for and at what price.
import type { Fact } from '../../catalog/facts/types.ts'
import type { Side } from '../load/types.ts'

/** Hours in the month AWS prices with. */
export const HOURS = 730
const SECONDS = HOURS * 3600
const KB_PER_GB = 1024 * 1024

export type Part = 'servers' | 'requests' | 'storage' | 'transfer'

/** A price that drops as the month's total grows. The last tier has no end. */
export interface Tier {
  upTo: number | null
  usd: number
}

export type Charge =
  /** Paid by the hour, whether used or not. */
  | {
      kind: 'hourly'
      what: string
      units: number
      usdPerHour: Fact
      /** Servers that are added when average traffic needs more. */
      scaling?: { max: number; serviceS: number; perUnit: number; busy: number }
    }
  /** Paid for each read or write. */
  | {
      kind: 'request'
      what: string
      side: Side
      /** Price of `per` units. */
      tiers: Tier[]
      per: number
      /** Units each request uses. */
      units: number
      /** The units are tokens sent, which may be counted instead. */
      tokens?: boolean
      source: string | null
      estimate: boolean
    }
  | { kind: 'storage'; what: string; gb: number; usdPerGbMonth: Fact }
  /** Paid for each minute each connection stays open. */
  | { kind: 'connection-minutes'; what: string; connections: number; usdPerMillion: Fact }
  /** Paid for the time code runs, by the memory it is given. */
  | { kind: 'run-time'; what: string; gb: number; tiers: Tier[]; source: string }
  /** Paid per GB read or passed through. */
  | { kind: 'data'; what: string; usdPerGb: Fact }
  /** Sent to users. 'internet' tiers count the whole account's data together. */
  | {
      kind: 'data-out'
      what: string
      pool: 'internet' | 'cdn'
      tiers: Tier[]
      source: string
    }
  /** Load balancer capacity units: the busiest of the things measured. */
  | {
      kind: 'capacity-units'
      what: string
      usdPerHour: Fact
      connectionsPerS: number
      requestsPerConnection: number
      gbPerHour: number
    }

/** What reaches one component on average. */
export interface Usage {
  readsPerS: number
  writesPerS: number
  /** Data sent back to users from here. */
  toUsersKbPerS: number
  /** Data read here or passing through, where that is charged for. */
  throughKbPerS: number
  /** Steps of DSA components run here a second. */
  stepsPerS?: number
  /** How long a request holds a place, where that is longer than usual. */
  heldS?: number
  /** How many runs of its code are going on at once. Only functions use it. */
  running?: number
  /** Tokens counted from what was sent, and the requests a second they came from. */
  tokensPerS?: number
  countedPerS?: number
}

export interface CostLine {
  component: string
  name: string
  part: Part
  what: string
  usd: number
  source: string | null
  estimate: boolean
}

export interface CostReport {
  totalUsd: number
  lines: CostLine[]
}

export interface Billed {
  component: string
  name: string
  charges: Charge[]
  usage: Usage
}

/** The price of an amount, tier by tier. */
export function tiered(amount: number, tiers: Tier[]): number {
  let usd = 0
  let below = 0
  for (const tier of tiers) {
    const top = tier.upTo === null ? amount : Math.min(amount, tier.upTo)
    if (top > below) usd += (top - below) * tier.usd
    if (tier.upTo === null || amount <= tier.upTo) break
    below = tier.upTo
  }
  return usd
}

export function monthlyCost(items: Billed[]): CostReport {
  const gbPerMonth = (kbPerS: number) => (kbPerS * SECONDS) / KB_PER_GB
  // Internet data is priced on the month's total, then shared out.
  const internetGb = items.reduce(
    (sum, { charges, usage }) =>
      sum +
      (charges.some((charge) => charge.kind === 'data-out' && charge.pool === 'internet')
        ? gbPerMonth(usage.toUsersKbPerS)
        : 0),
    0,
  )

  const lines: CostLine[] = []
  for (const { component, name, charges, usage } of items) {
    for (const charge of charges) {
      const add = (part: Part, usd: number, source: string | null, estimate: boolean) =>
        lines.push({ component, name, part, what: charge.what, usd, source, estimate })

      if (charge.kind === 'hourly') {
        const { scaling, usdPerHour } = charge
        let units = charge.units
        if (scaling) {
          const busy = usage.readsPerS * (usage.heldS ?? scaling.serviceS)
          const needed = Math.ceil(busy / (scaling.perUnit * scaling.busy))
          units = Math.min(Math.max(units, scaling.max), Math.max(units, needed))
        }
        add(
          'servers',
          units * usdPerHour.value * HOURS,
          usdPerHour.source,
          // How many are added rests on estimates.
          usdPerHour.estimate || units !== charge.units,
        )
      } else if (charge.kind === 'request') {
        const rate = charge.side === 'write' ? usage.writesPerS : usage.readsPerS
        const counted = (charge.tokens && usage.countedPerS) || 0
        const units = (rate - counted) * charge.units + (counted ? usage.tokensPerS! : 0)
        add(
          'requests',
          tiered(units * SECONDS, charge.tiers) / charge.per,
          charge.source,
          // Counted tokens are worked out from the length of the text.
          charge.estimate || counted > 0,
        )
      } else if (charge.kind === 'connection-minutes') {
        const { connections, usdPerMillion } = charge
        const millions = (connections * HOURS * 60) / 1_000_000
        add('requests', millions * usdPerMillion.value, usdPerMillion.source, usdPerMillion.estimate)
      } else if (charge.kind === 'run-time') {
        const gbSeconds = (usage.running ?? 0) * charge.gb * SECONDS
        // How long each run takes is an estimate.
        add('servers', tiered(gbSeconds, charge.tiers), charge.source, true)
      } else if (charge.kind === 'storage') {
        const { gb, usdPerGbMonth } = charge
        add('storage', gb * usdPerGbMonth.value, usdPerGbMonth.source, usdPerGbMonth.estimate)
      } else if (charge.kind === 'data') {
        const { usdPerGb } = charge
        add(
          'transfer',
          gbPerMonth(usage.throughKbPerS) * usdPerGb.value,
          usdPerGb.source,
          usdPerGb.estimate,
        )
      } else if (charge.kind === 'data-out') {
        const gb = gbPerMonth(usage.toUsersKbPerS)
        const usd =
          charge.pool === 'cdn'
            ? tiered(gb, charge.tiers)
            : internetGb > 0
              ? (tiered(internetGb, charge.tiers) * gb) / internetGb
              : 0
        // The sizes of the responses are made up, so the total is an estimate.
        add('transfer', usd, charge.source, true)
      } else {
        const connections = usage.readsPerS / charge.requestsPerConnection / charge.connectionsPerS
        const gbPerHour = (usage.throughKbPerS * 3600) / KB_PER_GB
        const units = Math.max(connections, gbPerHour / charge.gbPerHour)
        add('requests', units * charge.usdPerHour.value * HOURS, charge.usdPerHour.source, true)
      }
    }
  }

  return { totalUsd: lines.reduce((sum, line) => sum + line.usd, 0), lines }
}
