/** A min-heap of the k biggest: a new count only has to beat the smallest. */
export const solution = `function createTopK(k) {
  const counts = new Map()
  const heap = []

  const swap = (a, b) => ([heap[a], heap[b]] = [heap[b], heap[a]])

  // A count that grew may now be bigger than the ones under it.
  const down = (i) => {
    while (true) {
      let least = i
      for (const child of [2 * i + 1, 2 * i + 2]) {
        if (child < heap.length && heap[child].count < heap[least].count) least = child
      }
      if (least === i) return
      swap(i, least)
      i = least
    }
  }

  const up = (i) => {
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (heap[parent].count <= heap[i].count) return
      swap(i, parent)
      i = parent
    }
  }

  return {
    heap,
    add(item) {
      const count = (counts.get(item) ?? 0) + 1
      counts.set(item, count)
      const at = heap.findIndex((entry) => entry.item === item)
      if (at >= 0) {
        heap[at].count = count
        down(at)
      } else if (heap.length < k) {
        heap.push({ item, count })
        up(heap.length - 1)
      } else if (count > heap[0].count) {
        heap[0] = { item, count }
        down(0)
      }
    },
    top() {
      return [...heap].sort((a, b) => b.count - a.count).map((entry) => ({ ...entry }))
    },
  }
}
`
