// The cache eviction lab in Python. A Cache box can run it too.
export const pythonStarter = `# Make a cache that holds at most capacity keys.
# get(key) gives the value, or None if it isn't held.
# set(key, value) stores it, dropping something else if the cache is full.
# This is MicroPython: a plain dict doesn't remember the order keys went in.
class Cache:
    def __init__(self, capacity):
        self.capacity = capacity

    def get(self, key):
        return None

    def set(self, key, value):
        pass


def create_cache(capacity):
    return Cache(capacity)
`

export const pythonSolution = `# Least recently used, as a dict to find a key and a linked list to keep the order.
class Entry:
    def __init__(self, key, value):
        self.key = key
        self.value = value
        self.before = None
        self.after = None


class Cache:
    def __init__(self, capacity):
        self.capacity = capacity
        self.entries = {}
        # A ring: after the end is the oldest entry, before it the newest.
        self.end = Entry(None, None)
        self.end.before = self.end.after = self.end

    def unlink(self, entry):
        entry.before.after = entry.after
        entry.after.before = entry.before

    def put_last(self, entry):
        entry.before = self.end.before
        entry.after = self.end
        entry.before.after = entry
        self.end.before = entry

    def get(self, key):
        entry = self.entries.get(key)
        if entry is None:
            return None
        # Put back at the end: it is now the most recently used.
        self.unlink(entry)
        self.put_last(entry)
        return entry.value

    def set(self, key, value):
        entry = self.entries.get(key)
        if entry is None:
            if len(self.entries) >= self.capacity:
                oldest = self.end.after
                self.unlink(oldest)
                del self.entries[oldest.key]
            entry = self.entries[key] = Entry(key, value)
        else:
            entry.value = value
            self.unlink(entry)
        self.put_last(entry)


def create_cache(capacity):
    return Cache(capacity)
`
