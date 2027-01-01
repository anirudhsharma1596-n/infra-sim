/** A hash ring with several points for each server. Used by the tests only. */
export const solution = `const points = 100
const rings = new Map()

// Every server's points around the circle, in order. Built once for each list.
function ringFor(servers) {
  const id = servers.join()
  if (!rings.has(id)) {
    const ring = []
    for (const server of servers) {
      for (let i = 0; i < points; i++) ring.push({ at: hash(server + '#' + i), server })
    }
    rings.set(id, ring.sort((a, b) => a.at - b.at))
  }
  return rings.get(id)
}

// A key belongs to the first point at or after it, going round to the start.
function shardFor(key, servers) {
  const ring = ringFor(servers)
  const at = hash(key)
  let low = 0
  let high = ring.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (ring[middle].at < at) low = middle + 1
    else high = middle
  }
  return ring[low % ring.length].server
}
`
