// The consistent hashing lab in Python.
export const pythonStarter = `# Which server holds this key?
# servers is a list such as ['A', 'B', 'C', 'D'].
# hash(text) gives a number from 0 to 4294967295.
def shard_for(key, servers):
    return servers[hash(key) % len(servers)]
`

export const pythonSolution = `POINTS = 100
rings = {}


# Every server's points around the circle, in order. Built once for each list.
def ring_for(servers):
    name = ','.join(servers)
    if name not in rings:
        ring = [(hash(server + '#' + str(i)), server) for server in servers for i in range(POINTS)]
        ring.sort()
        rings[name] = ring
    return rings[name]


# A key belongs to the first point at or after it, going round to the start.
def shard_for(key, servers):
    ring = ring_for(servers)
    at = hash(key)
    low = 0
    high = len(ring)
    while low < high:
        middle = (low + high) // 2
        if ring[middle][0] < at:
            low = middle + 1
        else:
            high = middle
    return ring[low % len(ring)][1]
`
