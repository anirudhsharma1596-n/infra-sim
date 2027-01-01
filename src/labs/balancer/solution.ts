/** Fewest requests in hand, starting somewhere new each time to share ties. */
export const solution = `let next = 0

function pick(servers, req) {
  next = (next + 1) % servers.length
  let best = servers[next]
  for (let i = 1; i < servers.length; i++) {
    const server = servers[(next + i) % servers.length]
    if (server.active < best.active) best = server
  }
  return best.id
}
`
