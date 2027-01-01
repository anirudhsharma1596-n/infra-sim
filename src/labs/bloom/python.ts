// The Bloom filter lab in Python.
export const pythonStarter = `# Remember which items were added, using only size bits.
# bits holds size numbers, each 0 or 1. hash(text) gives a number up to 4294967295.
# has(item) may wrongly say yes, but must never wrongly say no.
class Filter:
    def __init__(self, size, hashes):
        self.bits = [0] * size
        self.hashes = hashes

    def add(self, item):
        self.bits[hash(item) % len(self.bits)] = 1

    def has(self, item):
        return self.bits[hash(item) % len(self.bits)] == 1


def create_filter(size, hashes):
    return Filter(size, hashes)
`

export const pythonSolution = `# One bit for each of several hashes; yes only if all of them are set.
class Filter:
    def __init__(self, size, hashes):
        self.bits = [0] * size
        self.hashes = hashes

    def places(self, item):
        return [hash(str(i) + ':' + item) % len(self.bits) for i in range(self.hashes)]

    def add(self, item):
        for place in self.places(item):
            self.bits[place] = 1

    def has(self, item):
        return all(self.bits[place] == 1 for place in self.places(item))


def create_filter(size, hashes):
    return Filter(size, hashes)
`
