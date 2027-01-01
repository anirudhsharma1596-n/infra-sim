// A database on its own servers: which of them are up, what they can take, and
// which keys nothing can answer. Failures act here, second by second.
import type { NodeModel, Topology } from './types.ts'

export interface SideSnapshot {
  /** For each part of the keys, the share of requests nothing can answer. */
  lost: number[]
  /** Servers' worth of room: one figure for all the keys, or one for each part. */
  servers: number[]
}

export interface Snapshot {
  read: SideSnapshot
  write: SideSnapshot
  up: number
  of: number
  /** Something took over this second, or no longer has to. */
  tookOver?: 'standby' | 'election' | 'primary-back'
}

/** What a stopped server was doing. */
export type Stopped = 'primary' | 'secondary' | 'node'

export interface Cluster {
  /** Stops one server, the one that matters most first. */
  kill: (second: number, until: number) => Stopped | null
  /** Stops every server in a zone, and says how many that was. */
  loseZone: (second: number, zone: number, until: number) => number
  /** Call once for each second, in order. */
  at: (second: number) => Snapshot
}

interface Server {
  zone: number
  downUntil: number
}

const server = (zone: number): Server => ({ zone, downUntil: 0 })
const alive = (item: Server, second: number) => second >= item.downUntil
const stop = (item: Server, until: number) => {
  item.downUntil = Math.max(item.downUntil, until)
}

function stopZone(servers: Server[], zone: number, until: number): number {
  const hit = servers.filter((item) => item.zone === zone)
  for (const item of hit) stop(item, until)
  return hit.length
}

/** How many parts the keys are split into. */
export function partsOf(topology: Topology): number {
  if (topology.engine === 'mongodb') return topology.shards
  return topology.engine === 'cassandra' ? topology.nodes : 1
}

/** One primary in the first zone, its standby in the second, and read replicas. */
function postgres(topology: Extract<Topology, { engine: 'postgres' }>): Cluster {
  const { replicas, standby, zones, failoverS } = topology
  const readers = Array.from({ length: replicas }, (_, i) => server((i + 1) % zones))
  /** When the primary is not taking requests, and what ends that. */
  let away = { from: 0, to: 0, ends: undefined as Snapshot['tookOver'] }
  let standbyDownUntil = 0

  const primaryUp = (second: number) => second < away.from || second >= away.to
  const losePrimary = (second: number, until: number) => {
    const ready = standby && second >= standbyDownUntil ? second + failoverS : Infinity
    const ends = ready <= until ? 'standby' : ready < Infinity ? 'primary-back' : undefined
    away = { from: second, to: Math.min(until, ready), ends }
  }

  return {
    kill(second, until) {
      if (primaryUp(second)) {
        losePrimary(second, until)
        return 'primary'
      }
      const reader = readers.find((item) => alive(item, second))
      if (!reader) return null
      stop(reader, until)
      return 'secondary'
    },

    loseZone(second, zone, until) {
      let stopped = stopZone(readers, zone, until)
      if (standby && zone === 1) {
        standbyDownUntil = until
        stopped += 1
      }
      if (zone === 0 && primaryUp(second)) {
        losePrimary(second, until)
        stopped += 1
      }
      return stopped
    },

    at(second) {
      const up = primaryUp(second)
      const reading = (up ? 1 : 0) + readers.filter((item) => alive(item, second)).length
      return {
        read: { lost: [reading ? 0 : 1], servers: [reading] },
        write: { lost: [up ? 0 : 1], servers: [up ? 1 : 0] },
        up: reading,
        of: 1 + replicas,
        ...(second === away.to && away.ends && { tookOver: away.ends }),
      }
    },
  }
}

/** Shards by key. Each is a replica set that needs most of itself to have a primary. */
function mongodb(topology: Extract<Topology, { engine: 'mongodb' }>): Cluster {
  const { copies, zones, electionS } = topology
  const shards = Array.from({ length: topology.shards }, () => ({
    members: Array.from({ length: copies }, (_, i) => server(i % zones)),
    primary: 0,
    /** Since when there has been a majority but no primary. */
    waitingSince: null as number | null,
  }))
  const majority = Math.floor(copies / 2) + 1
  const members = shards.flatMap((shard) => shard.members)

  return {
    kill(second, until) {
      const shard = shards.find((item) => alive(item.members[item.primary]!, second))
      if (shard) {
        stop(shard.members[shard.primary]!, until)
        return 'primary'
      }
      const member = members.find((item) => alive(item, second))
      if (!member) return null
      stop(member, until)
      return 'secondary'
    },

    loseZone: (_second, zone, until) => stopZone(members, zone, until),

    at(second) {
      let elected = false as boolean
      const open = shards.map((shard) => {
        const enough = shard.members.filter((item) => alive(item, second)).length >= majority
        if (!enough || alive(shard.members[shard.primary]!, second)) {
          shard.waitingSince = null
          return enough
        }
        shard.waitingSince ??= second
        if (second - shard.waitingSince < electionS) return false
        shard.primary = shard.members.findIndex((item) => alive(item, second))
        shard.waitingSince = null
        elected = true
        return true
      })
      // Reads and writes both go to the primary.
      const side = (): SideSnapshot => ({
        lost: open.map((is) => (is ? 0 : 1)),
        servers: open.map((is) => (is ? 1 : 0)),
      })
      return {
        read: side(),
        write: side(),
        up: members.filter((item) => alive(item, second)).length,
        of: members.length,
        ...(elected && { tookOver: 'election' as const }),
      }
    },
  }
}

/** Equal nodes on a ring, with each key's copies in different zones where it can. */
function cassandra(topology: Extract<Topology, { engine: 'cassandra' }>): Cluster {
  const { copies, readNeeds, writeNeeds, zones } = topology
  const nodes = Array.from({ length: topology.nodes }, (_, i) => server(i % zones))
  /** The nodes holding each part of the keys, walking round from its own node. */
  const holders = nodes.map((_, start) => {
    const walk = nodes.map((_, step) => nodes[(start + step) % nodes.length]!)
    const chosen: Server[] = []
    for (const node of walk) {
      if (chosen.length < copies && !chosen.some((other) => other.zone === node.zone)) {
        chosen.push(node)
      }
    }
    for (const node of walk) {
      if (chosen.length < copies && !chosen.includes(node)) chosen.push(node)
    }
    return chosen
  })

  return {
    kill(second, until) {
      const node = nodes.find((item) => alive(item, second))
      if (!node) return null
      stop(node, until)
      return 'node'
    },

    loseZone: (_second, zone, until) => stopZone(nodes, zone, until),

    at(second) {
      const up = nodes.filter((item) => alive(item, second)).length
      const answering = holders.map((chosen) => chosen.filter((item) => alive(item, second)).length)
      return {
        // A read asks as many copies as it needs. A write goes to every copy.
        read: {
          lost: answering.map((count) => (count >= readNeeds ? 0 : 1)),
          servers: [up / readNeeds],
        },
        write: {
          lost: answering.map((count) => (count >= writeNeeds ? 0 : 1)),
          servers: [up / copies],
        },
        up,
        of: nodes.length,
      }
    },
  }
}

export function createCluster(topology: Topology): Cluster {
  if (topology.engine === 'postgres') return postgres(topology)
  return topology.engine === 'mongodb' ? mongodb(topology) : cassandra(topology)
}

/** Requests a second it can take with everything up. */
export function capacityOf(model: Extract<NodeModel, { kind: 'cluster' }>) {
  const { read, write } = createCluster(model.topology).at(0)
  const rate = ({ servers }: SideSnapshot, ms: number) =>
    (servers.reduce((sum, count) => sum + count, 0) * model.atOnce * 1000) / ms
  return { reads: rate(read, model.readMs), writes: rate(write, model.writeMs) }
}
