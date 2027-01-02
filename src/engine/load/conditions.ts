// What is working at each second of a load run: which servers are up, which a
// load balancer still sends to, what has been emptied, and whether private
// servers have a way out. Failures and Auto Scaling act here.
import type { Failure } from '../project.ts'
import { createCluster, type Snapshot, type Stopped } from './cluster.ts'
import type { Event, Fleet, LoadInput, NodeModel, Side, Topology } from './types.ts'

/** A group of servers that share one queue. */
export interface Lane {
  key: string
  /** Of the requests that reach a working server. */
  share: number
  servers: number
  serviceMs: number
  queueMax: number
  /** It holds the slow server only. */
  isSlow?: boolean
  /** One queue for fast and slow servers: the share that lands on a slow one. */
  mixed?: { slowShare: number; usualMs: number; slowMs: number }
}

export interface State {
  /** Share of requests sent to something that isn't there. */
  lost: number
  serviceMs: number
  /** Empty for a managed limit, or when nothing is left. */
  lanes: Lane[]
  up?: number
  of?: number
  /** A database on servers: its reads and writes, part by part. */
  sides?: Record<Side, { lost: number[]; lanes: Lane[] }>
  /** More connections are wanted than the database allows. */
  refused?: { wanted: number; allowed: number }
}

interface Server {
  zone: number
  readyAt: number
  downUntil: number
  slowUntil: number
  factor: number
  /** Whether the load balancer sends to it. */
  registered: boolean
  downFor: number
  upFor: number
  wasDown: boolean
  /** Down while another server could have taken its requests. */
  missed: boolean
  replacement?: Server
}

const ZONES = ['a', 'b', 'c']
/** How much slower, unless the failure says. */
export const SLOW_FACTOR = 5

const server = (zone: number, readyAt = 0): Server => ({
  zone,
  readyAt,
  downUntil: 0,
  slowUntil: 0,
  factor: 1,
  registered: true,
  downFor: 0,
  upFor: 0,
  wasDown: false,
  missed: false,
})

const active = (failure: Failure, second: number) =>
  second >= failure.atS && second < failure.atS + failure.forS

const count = (value: number) => value.toLocaleString('en-US')
const percent = (share: number) => `${Math.round(share * 100)}%`
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length

/** What to say when one server of a database stops. */
function stoppedText(name: string, topology: Topology, stopped: Stopped): string {
  if (topology.engine === 'cassandra') return `A node of ${name} stopped.`
  if (topology.engine === 'postgres') {
    if (stopped === 'secondary') return `A read replica of ${name} stopped.`
    return topology.standby
      ? `The primary of ${name} stopped. Its standby takes over in about ${topology.failoverS} s.`
      : `The primary of ${name} stopped. It has no standby, so writes fail until it is back.`
  }
  if (topology.copies === 1) return `A server of ${name} stopped. Its shard has no other copy.`
  if (stopped === 'secondary') return `A secondary of ${name} stopped.`
  const lost = topology.majorityWrites
    ? ''
    : ' Writes made just before may be lost: with write concern 1 they were not yet copied.'
  return `A primary of ${name} stopped. Its shard elects another in up to ${topology.electionS} s.${lost}`
}

export function createConditions(input: LoadInput) {
  const failures = input.failures ?? []
  const name = (id: string) => input.nodes.find((node) => node.id === id)?.name ?? id
  const events: Event[] = []
  const say = (second: number, text: string) => events.push({ second, text })

  const zoneDown = (zone: number, second: number) =>
    failures.some(
      (failure) =>
        failure.kind === 'lose-zone' && failure.target === ZONES[zone] && active(failure, second),
    )

  // Caches: when they are gone, and when they come back with nothing in them.
  const gone = new Map<string, { from: number; to: number }[]>()
  const emptied = new Map<string, number[]>()
  const empty = (id: string, second: number) =>
    emptied.set(id, [...(emptied.get(id) ?? []), second])

  for (const failure of failures) {
    if (failure.kind === 'empty-cache') {
      empty(failure.target, failure.atS)
      if (input.models[failure.target]) say(failure.atS, `${name(failure.target)} was emptied.`)
    }
  }
  for (const [id, model] of Object.entries(input.models)) {
    if (model.kind !== 'pool' || !model.replicas) continue
    const { replicas, zones, failoverS, replaceS } = model.replicas
    for (const failure of failures) {
      // The main node is in zone a.
      const zoneLost = failure.kind === 'lose-zone' && failure.target === 'a'
      const killed = failure.kind === 'kill-server' && failure.target === id
      if (!zoneLost && !killed) continue

      const from = failure.atS
      const takesOver = replicas > 0 && (killed || zones > 1)
      if (takesOver) {
        gone.set(id, [...(gone.get(id) ?? []), { from, to: from + failoverS }])
        say(from, `${name(id)} lost its main node. A replica is taking over.`)
        continue
      }
      // With one zone, nothing can be put in place until the zone is back.
      const to = from + (killed || zones > 1 ? Math.min(failure.forS, replaceS) : failure.forS)
      gone.set(id, [...(gone.get(id) ?? []), { from, to }])
      empty(id, to)
      say(from, `${name(id)} is gone: it has no replica to take over.`)
      say(to, `${name(id)} is back, with nothing in it.`)
    }
  }

  // Databases on servers.
  const clusters = new Map(
    Object.entries(input.models).flatMap(([id, model]) =>
      model.kind === 'cluster'
        ? [[id, { topology: model.topology, cluster: createCluster(model.topology) }] as const]
        : [],
    ),
  )
  /** Share of reads and of writes nothing could answer, the second before. */
  const failing = new Map<string, string>()
  const connectionsWanted = new Map<string, number>()

  // App servers, one by one.
  const fleets = new Map(
    Object.entries(input.models).flatMap(([id, model]) =>
      model.kind === 'pool' && model.fleet
        ? [
            [
              id,
              Array.from({ length: model.instances }, (_, i) => server(i % model.fleet!.zones)),
            ] as const,
          ]
        : [],
    ),
  )

  const alive = (item: Server, second: number) => second >= item.readyAt && second >= item.downUntil

  /** The zones a server could be started in. */
  const upZones = (fleet: Fleet, second: number) =>
    Array.from({ length: fleet.zones }, (_, zone) => zone).filter((zone) => !zoneDown(zone, second))

  /** Of those, the one with the fewest servers. */
  const emptiest = (zones: number[], servers: Server[], second: number) => {
    const inZone = (zone: number) =>
      servers.filter((item) => item.zone === zone && second >= item.downUntil).length
    return [...zones].sort((a, b) => inZone(a) - inZone(b))[0]!
  }

  /**
   * Which server to take away: one still starting, then a stopped one, then the
   * newest. A replacement is left, so what it replaces isn't forgotten.
   */
  function spare(servers: Server[], second: number): Server {
    const replacing = new Set(servers.map((item) => item.replacement))
    const newest = [...servers].reverse()
    return (
      newest.find((item) => second < item.readyAt && !replacing.has(item)) ??
      newest.find((item) => second >= item.readyAt && !alive(item, second)) ??
      newest.find((item) => alive(item, second)) ??
      newest[0]!
    )
  }

  /** What the learner changes while the run plays. */
  function startChanges(second: number) {
    for (const change of input.changes ?? []) {
      if (change.atS !== second) continue
      if (change.kind === 'traffic') {
        say(second, `You changed the traffic to ${count(change.rps)} requests/s.`)
        continue
      }
      const servers = fleets.get(change.target)
      const model = input.models[change.target]
      if (!servers || model?.kind !== 'pool' || !model.fleet) continue

      if (change.kind === 'add-server') {
        const zones = upZones(model.fleet, second)
        if (!zones.length) {
          say(second, `There is no working zone to start a server for ${name(change.target)} in.`)
          continue
        }
        const { startS } = model.fleet
        servers.push(server(emptiest(zones, servers, second), second + startS))
        say(second, `You added a server to ${name(change.target)}. It is ready in ${startS} s.`)
      } else if (servers.length > 1) {
        const gone = spare(servers, second)
        servers.splice(servers.indexOf(gone), 1)
        for (const item of servers) if (item.replacement === gone) item.replacement = undefined
        say(second, `You removed a server from ${name(change.target)}.`)
      }
    }
  }

  function startFailures(second: number) {
    for (const failure of failures) {
      if (failure.atS !== second) continue
      const until = second + failure.forS

      const database = clusters.get(failure.target)
      if (failure.kind === 'kill-server' && database) {
        const stopped = database.cluster.kill(second, until)
        if (stopped) say(second, stoppedText(name(failure.target), database.topology, stopped))
      } else if (failure.kind === 'kill-server' || failure.kind === 'slow-server') {
        const chosen = fleets.get(failure.target)?.find((item) => alive(item, second))
        if (!chosen) continue
        if (failure.kind === 'kill-server') {
          chosen.downUntil = until
          say(second, `A server in ${name(failure.target)} stopped.`)
        } else {
          chosen.slowUntil = until
          chosen.factor = failure.factor ?? SLOW_FACTOR
          say(second, `One server in ${name(failure.target)} became ${chosen.factor}× slower.`)
        }
      } else if (failure.kind === 'lose-zone') {
        say(second, `Zone ${failure.target} failed.`)
        for (const [id, servers] of fleets) {
          const hit = servers.filter((item) => ZONES[item.zone] === failure.target)
          for (const item of hit) item.downUntil = Math.max(item.downUntil, until)
          if (hit.length) {
            say(second, `${hit.length} of ${servers.length} servers in ${name(id)} stopped.`)
          }
        }
        for (const [id, { cluster }] of clusters) {
          const stopped = cluster.loseZone(second, ZONES.indexOf(failure.target), until)
          if (stopped) say(second, `${stopped} of the servers in ${name(id)} stopped.`)
        }
        if (input.network?.nat === 'one' && failure.target === 'a') {
          say(second, 'The only NAT gateway was in that zone, so private servers have no way out.')
        }
      } else if (failure.kind === 'ai-down' && input.models[failure.target]) {
        say(second, `${name(failure.target)} stopped answering.`)
      } else if (failure.kind === 'slow' && input.models[failure.target]) {
        const factor = failure.factor ?? SLOW_FACTOR
        say(second, `${name(failure.target)} became ${factor}× slower.`)
      }
    }
  }

  /** Health checks: the load balancer leaves a server out, and takes it back. */
  function check(id: string, servers: Server[], fleet: Fleet, second: number) {
    // Servers lost together have the same thing to report, which is said once.
    const report = (text: string) => {
      // Servers that ask a queue for work have no load balancer to speak of.
      if (fleet.balancer?.pull) return
      if (!events.some((event) => event.second === second && event.text === text)) {
        say(second, text)
      }
    }
    const unnoticed = (noticeS: number, why: string) =>
      report(
        `The load balancer didn't notice: it takes ${noticeS} s of failed health checks, and ${why}.`,
      )

    for (const item of servers) {
      if (second < item.readyAt) continue
      const up = alive(item, second)
      if (up && item.wasDown) report(`The stopped server in ${name(id)} is back.`)
      item.wasDown = !up

      if (!fleet.balancer) continue
      const { noticeS, rejoinS } = fleet.balancer
      // Back while the load balancer was still sending to it.
      if (up && item.registered && item.missed) {
        unnoticed(noticeS, `the server in ${name(id)} was back after ${item.downFor} s`)
      }
      item.downFor = up ? 0 : item.downFor + 1
      item.upFor = up ? item.upFor + 1 : 0
      item.missed =
        !up && (item.missed || servers.some((other) => other !== item && alive(other, second)))

      if (item.registered && item.downFor > noticeS) {
        item.registered = false
        report(`The load balancer stopped sending to the stopped server in ${name(id)}.`)
      } else if (!item.registered && item.upFor > rejoinS) {
        item.registered = true
        report(`The load balancer sends to the server in ${name(id)} again.`)
      }
      // Or still down, and still sent to, when the run ends.
      if (item.registered && item.missed && second === input.traffic.durationS - 1) {
        unnoticed(noticeS, `the run ended ${item.downFor} s after the server in ${name(id)} stopped`)
      }
    }
  }

  /** Auto Scaling: replace what is dead, and add when busy. */
  function scale(
    id: string,
    servers: Server[],
    model: Extract<NodeModel, { kind: 'pool' }>,
    second: number,
    load: number,
    heldMs: number,
  ) {
    const fleet = model.fleet!
    const zones = upZones(fleet, second)
    const start = () => {
      const item = server(emptiest(zones, servers, second), second + fleet.startS)
      servers.push(item)
      return item
    }

    // A server whose replacement is ready is taken away.
    for (let i = servers.length - 1; i >= 0; i--) {
      const replacement = servers[i]!.replacement
      if (replacement && second >= replacement.readyAt) servers.splice(i, 1)
    }
    if (!zones.length) return

    for (const item of [...servers]) {
      if (second < item.readyAt || alive(item, second) || item.replacement) continue
      item.replacement = start()
      say(second, `Auto Scaling is starting a new server for ${name(id)}.`)
    }

    const running = servers.filter((item) => alive(item, second)).length
    const starting = servers.filter((item) => second < item.readyAt).length
    const perServer = model.servers / model.instances
    const serviceS = heldMs / 1000
    if (load <= ((running * perServer) / serviceS) * fleet.scaleAt) return

    const needed = Math.ceil((load * serviceS) / (perServer * fleet.scaleAt))
    const extra = Math.min(needed, fleet.max) - running - starting
    if (extra <= 0) return
    for (let i = 0; i < extra; i++) start()
    say(second, `${name(id)} is busy: Auto Scaling is starting ${extra} more.`)
  }

  function fleetState(
    id: string,
    model: Extract<NodeModel, { kind: 'pool' }>,
    second: number,
    factor: number,
  ): State {
    const fleet = model.fleet!
    const ready = fleets.get(id)!.filter((item) => second >= item.readyAt)
    const registered = fleet.balancer ? ready.filter((item) => item.registered) : ready
    // With nothing healthy left, the load balancer sends to all of them.
    const targets = registered.length ? registered : ready
    const working = targets.filter((item) => alive(item, second))
    const serviceMs = model.serviceMs * factor
    const state: State = {
      lost: targets.length ? 1 - working.length / targets.length : 1,
      serviceMs,
      lanes: [],
      up: ready.filter((item) => alive(item, second)).length,
      of: ready.length,
    }
    if (!working.length) return state

    const perServer = model.servers / model.instances
    const slow = working.filter((item) => second < item.slowUntil)
    const fast = working.length - slow.length
    const lane = (key: string, count: number, ms: number): Lane => ({
      key,
      share: count / working.length,
      servers: count * perServer,
      serviceMs: ms,
      queueMax: (model.queueMax * count) / working.length,
    })

    if (!slow.length) state.lanes = [lane(id, working.length, serviceMs)]
    else if (fleet.balancer?.leastOutstanding) {
      // Each server takes work as fast as it finishes it.
      const slowRate = slow.reduce((sum, item) => sum + 1 / item.factor, 0)
      const rate = fast + slowRate
      state.lanes = [
        {
          ...lane(id, working.length, (serviceMs * working.length) / rate),
          mixed: {
            slowShare: slowRate / rate,
            usualMs: serviceMs,
            slowMs: serviceMs * slow[0]!.factor,
          },
        },
      ]
    } else {
      // Every server gets the same share, however slow it is.
      if (fast) state.lanes.push(lane(id, fast, serviceMs))
      state.lanes.push({
        ...lane(`${id}|slow`, slow.length, serviceMs * slow[0]!.factor),
        isSlow: true,
      })
    }
    return state
  }

  /** Says so when what a database can answer changes. */
  function report(id: string, snapshot: Snapshot, second: number) {
    if (snapshot.tookOver) {
      say(
        second,
        {
          standby: `The standby of ${name(id)} took over.`,
          election: `${name(id)} elected a new primary.`,
          'primary-back': `The primary of ${name(id)} was back before its standby could take over.`,
        }[snapshot.tookOver],
      )
    }
    const failed = [
      [mean(snapshot.read.lost), 'reads'] as const,
      [mean(snapshot.write.lost), 'writes'] as const,
    ].flatMap(([share, what]) => (share ? [`${percent(share)} of ${what}`] : []))
    const now = failed.length ? `${name(id)} can’t answer ${failed.join(' and ')}.` : ''
    if (now === (failing.get(id) ?? '')) return
    failing.set(id, now)
    say(second, now || `${name(id)} answers everything again.`)
  }

  function clusterState(
    id: string,
    model: Extract<NodeModel, { kind: 'cluster' }>,
    second: number,
    factor: number,
  ): State {
    const snapshot = clusters.get(id)!.cluster.at(second)
    report(id, snapshot, second)
    const side = (which: Side) => {
      const { lost, servers } = snapshot[which]
      const serviceMs = (which === 'read' ? model.readMs : model.writeMs) * factor
      return {
        lost,
        lanes: servers.map((count, i) => ({
          key: String(i),
          share: 1 / servers.length,
          servers: count * model.atOnce,
          serviceMs,
          queueMax: model.queueMax,
        })),
      }
    }
    const gone = [...snapshot.read.lost, ...snapshot.write.lost].every((share) => share >= 1)
    return {
      lost: gone ? 1 : 0,
      serviceMs: model.readMs * factor,
      lanes: [],
      sides: { read: side('read'), write: side('write') },
      up: snapshot.up,
      of: snapshot.of,
    }
  }

  /** PostgreSQL turns away the app servers it has no connections left for. */
  function limitConnections(states: Map<string, State>, second: number) {
    for (const [id, { topology }] of clusters) {
      if (topology.engine !== 'postgres') continue
      const servers = topology.callers.reduce((sum, caller) => {
        const model = input.models[caller]
        return sum + (states.get(caller)?.up ?? (model?.kind === 'pool' ? model.instances : 0))
      }, 0)
      const wanted = servers * topology.connectionsPerServer
      if (wanted <= topology.maxConnections) continue

      const state = states.get(id)!
      const allowed = topology.maxConnections
      const refused = 1 - allowed / wanted
      for (const side of Object.values(state.sides!)) {
        side.lost = side.lost.map((lost) => 1 - (1 - lost) * (1 - refused))
      }
      state.refused = { wanted, allowed }
      if (connectionsWanted.get(id) !== wanted) {
        connectionsWanted.set(id, wanted)
        say(
          second,
          `App servers want ${count(wanted)} connections to ${name(id)}, which allows ${count(allowed)}. The rest are refused.`,
        )
      }
    }
  }

  return {
    events,

    /**
     * The state of every component at this second. Call once for each second, in
     * order. `load` is what reached a component the second before.
     */
    /** `held` is how long a request holds a place, where that is not the usual. */
    at(
      second: number,
      load: (id: string) => number,
      held?: (id: string) => number | undefined,
    ): Map<string, State> {
      startFailures(second)
      startChanges(second)
      const states = new Map<string, State>()
      for (const [id, model] of Object.entries(input.models)) {
        const factor = failures.reduce(
          (product, failure) =>
            failure.kind === 'slow' && failure.target === id && active(failure, second)
              ? product * (failure.factor ?? SLOW_FACTOR)
              : product,
          1,
        )
        const serviceMs = (model.kind === 'cluster' ? model.readMs : model.serviceMs) * factor
        const down =
          failures.some(
            (failure) =>
              failure.kind === 'ai-down' && failure.target === id && active(failure, second),
          ) || !!gone.get(id)?.some(({ from, to }) => second >= from && second < to)

        if (model.kind === 'cluster') {
          states.set(id, clusterState(id, model, second, factor))
        } else if (model.kind !== 'pool') {
          states.set(id, { lost: down ? 1 : 0, serviceMs, lanes: [] })
        } else if (model.fleet) {
          const servers = fleets.get(id)!
          check(id, servers, model.fleet, second)
          if (model.fleet.max > 0) {
            scale(id, servers, model, second, load(id), held?.(id) ?? model.serviceMs)
          }
          states.set(id, fleetState(id, model, second, factor))
        } else {
          states.set(id, {
            // A payment provider also fails some of what reaches it.
            lost: down ? 1 : (model.failShare ?? 0),
            serviceMs,
            lanes: down
              ? []
              : [
                  {
                    key: id,
                    share: 1,
                    servers: model.servers,
                    serviceMs,
                    queueMax: model.queueMax,
                  },
                ],
          })
        }
      }
      limitConnections(states, second)
      return states
    },

    /** Seconds since a store was last emptied, if it has been. */
    emptiedFor(id: string, second: number): number | undefined {
      const past = (emptied.get(id) ?? []).filter((at) => at <= second)
      return past.length ? second - Math.max(...past) : undefined
    },

    /** Private servers have no way out through NAT. */
    natDown: (second: number) => input.network?.nat === 'one' && zoneDown(0, second),
  }
}
