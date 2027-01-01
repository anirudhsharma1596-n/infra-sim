// The load balancing lab in Python.
export const pythonStarter = `# Which server should take this request?
# servers is a list such as [{'id': 'A', 'active': 3}, ...]. active is how many
# requests that server has now, working or waiting. req is {'id': ..., 'user': ...}.
# Return the id of one server.
turn = 0


def pick(servers, req):
    global turn
    turn = (turn + 1) % len(servers)
    return servers[turn]['id']
`

export const pythonSolution = `# Fewest requests in hand, starting somewhere new each time to share ties.
turn = 0


def pick(servers, req):
    global turn
    turn = (turn + 1) % len(servers)
    best = servers[turn]
    for i in range(1, len(servers)):
        server = servers[(turn + i) % len(servers)]
        if server['active'] < best['active']:
            best = server
    return best['id']
`
