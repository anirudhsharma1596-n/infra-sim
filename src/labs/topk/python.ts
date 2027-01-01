// The top K lab in Python.
export const pythonStarter = `# Keep the k most played songs.
# add(item) counts one play. top() lists {'item': ..., 'count': ...}, most played
# first. heap should hold those same k as a min-heap: heap[0] has the fewest
# plays, and the two under heap[i] are heap[2*i + 1] and heap[2*i + 2].
class TopK:
    def __init__(self, k):
        self.k = k
        self.counts = {}
        self.heap = []

    def add(self, item):
        self.counts[item] = self.counts.get(item, 0) + 1

    def top(self):
        # Sorting every song each time is the slow way. Keep the heap instead.
        most = sorted(self.counts.items(), key=lambda each: each[1], reverse=True)
        return [{'item': item, 'count': count} for item, count in most[: self.k]]


def create_top_k(k):
    return TopK(k)
`

export const pythonSolution = `# A min-heap of the k biggest: a new count only has to beat the smallest.
class TopK:
    def __init__(self, k):
        self.k = k
        self.counts = {}
        self.heap = []

    def swap(self, a, b):
        self.heap[a], self.heap[b] = self.heap[b], self.heap[a]

    # A count that grew may now be bigger than the ones under it.
    def down(self, i):
        while True:
            least = i
            for child in (2 * i + 1, 2 * i + 2):
                if child < len(self.heap) and self.heap[child]['count'] < self.heap[least]['count']:
                    least = child
            if least == i:
                return
            self.swap(i, least)
            i = least

    def up(self, i):
        while i > 0:
            parent = (i - 1) // 2
            if self.heap[parent]['count'] <= self.heap[i]['count']:
                return
            self.swap(i, parent)
            i = parent

    def add(self, item):
        count = self.counts.get(item, 0) + 1
        self.counts[item] = count
        for at, entry in enumerate(self.heap):
            if entry['item'] == item:
                entry['count'] = count
                self.down(at)
                return
        if len(self.heap) < self.k:
            self.heap.append({'item': item, 'count': count})
            self.up(len(self.heap) - 1)
        elif count > self.heap[0]['count']:
            self.heap[0] = {'item': item, 'count': count}
            self.down(0)

    def top(self):
        return sorted(self.heap, key=lambda entry: entry['count'], reverse=True)


def create_top_k(k):
    return TopK(k)
`
