/** Takes turns, which is fine until one server is slower than the rest. */
export const starter = `// Which server should take this request?
// servers is a list such as [{ id: 'A', active: 3 }, ...]. active is how many
// requests that server has now, working or waiting. req is { id, user }.
// Return the id of one server.
let next = 0

function pick(servers, req) {
  next = (next + 1) % servers.length
  return servers[next].id
}
`
