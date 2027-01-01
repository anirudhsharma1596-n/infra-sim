/** Spreads keys evenly, but moves most of them when the number of servers changes. */
export const starter = `// Which server holds this key?
// servers is a list such as ['A', 'B', 'C', 'D'].
// hash(text) gives a number from 0 to 4294967295.
function shardFor(key, servers) {
  return servers[hash(key) % servers.length]
}
`
