// The rate limiter lab in Python.
export const pythonStarter = `# Let each user make at most limit requests in any window_ms milliseconds.
# allow(user_id, now_ms) gives True to let the request through.
class Limiter:
    def __init__(self, limit, window_ms):
        self.limit = limit
        self.window_ms = window_ms
        self.windows = {}

    def allow(self, user_id, now_ms):
        # Counts each user's requests in the current window.
        window = now_ms // self.window_ms
        seen = self.windows.get(user_id)
        if seen is None or seen['window'] != window:
            seen = {'window': window, 'count': 0}
            self.windows[user_id] = seen
        if seen['count'] >= self.limit:
            return False
        seen['count'] += 1
        return True


def create_limiter(limit, window_ms):
    return Limiter(limit, window_ms)
`

export const pythonSolution = `# A token bucket: holds up to limit tokens, and refills as time passes.
class Limiter:
    def __init__(self, limit, window_ms):
        self.limit = limit
        self.window_ms = window_ms
        self.buckets = {}

    def allow(self, user_id, now_ms):
        tokens, at = self.buckets.get(user_id, (self.limit, now_ms))
        tokens = min(self.limit, tokens + (now_ms - at) / self.window_ms * self.limit)
        through = tokens >= 1
        self.buckets[user_id] = (tokens - 1 if through else tokens, now_ms)
        return through


def create_limiter(limit, window_ms):
    return Limiter(limit, window_ms)
`
