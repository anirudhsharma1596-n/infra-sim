// What is working at each second of a load run: which servers are up, which a
// load balancer still sends to, what has been emptied, and whether private
// servers have a way out. Failures and Auto Scaling act here.
import type { Failure } from '../project.ts'
import type { Event, Fleet, LoadInput, NodeModel } from './types.ts'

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
})

const active = (failure: Failure, second: number) =>
  second >= failure.atS && second < failure.atS + failure.forS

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

  function startFailures(second: number) {
    for (const failure of failures) {
      if (failure.atS !== second) continue
      const until = second + failure.forS

      if (failure.kind === 'kill-server' || failure.kind === 'slow-server') {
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
    for (const item of servers) {
      if (second < item.readyAt) continue
      const up = alive(item, second)
      if (up && item.wasDown) say(second, `The stopped server in ${name(id)} is back.`)
      item.wasDown = !up

      if (!fleet.balancer) continue
      item.downFor = up ? 0 : item.downFor + 1
      item.upFor = up ? item.upFor + 1 : 0
      if (item.registered && item.downFor > fleet.balancer.noticeS) {
        item.registered = false
        say(second, `The load balancer stopped sending to the stopped server in ${name(id)}.`)
      } else if (!item.registered && item.upFor > fleet.balancer.rejoinS) {
        item.registered = true
        say(second, `The load balancer sends to the server in ${name(id)} again.`)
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
  ) {
    const fleet = model.fleet!
    const zones = Array.from({ length: fleet.zones }, (_, zone) => zone).filter(
      (zone) => !zoneDown(zone, second),
    )
    const emptiest = () =>
      [...zones].sort(
        (a, b) =>
          servers.filter((item) => item.zone === a && second >= item.downUntil).length -
          servers.filter((item) => item.zone === b && second >= item.downUntil).length,
      )[0]!
    const start = () => {
      const item = server(emptiest(), second + fleet.startS)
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
    const serviceS = model.serviceMs / 1000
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

  return {
    events,

    /**
     * The state of every component at this second. Call once for each second, in
     * order. `load` is what reached a component the second before.
     */
    at(second: number, load: (id: string) => number): Map<string, State> {
      startFailures(second)
      const states = new Map<string, State>()
      for (const [id, model] of Object.entries(input.models)) {
        const factor = failures.reduce(
          (product, failure) =>
            failure.kind === 'slow' && failure.target === id && active(failure, second)
              ? product * (failure.factor ?? SLOW_FACTOR)
              : product,
          1,
        )
        const serviceMs = model.serviceMs * factor
        const down =
          failures.some(
            (failure) =>
              failure.kind === 'ai-down' && failure.target === id && active(failure, second),
          ) || !!gone.get(id)?.some(({ from, to }) => second >= from && second < to)

        if (model.kind === 'limit') {
          states.set(id, { lost: down ? 1 : 0, serviceMs, lanes: [] })
        } else if (model.fleet) {
          const servers = fleets.get(id)!
          check(id, servers, model.fleet, second)
          if (model.fleet.max > 0) scale(id, servers, model, second, load(id))
          states.set(id, fleetState(id, model, second, factor))
        } else {
          states.set(id, {
            lost: down ? 1 : 0,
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
