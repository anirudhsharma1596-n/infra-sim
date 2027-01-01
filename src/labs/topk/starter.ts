/** Right answers, but it sorts every song each time, and keeps no heap. */
export const starter = `// Keep the k most played songs.
// add(item) counts one play. top() lists { item, count }, most played first.
// heap should hold those same k as a min-heap: heap[0] has the fewest plays,
// and the two under heap[i] are heap[2*i + 1] and heap[2*i + 2].
function createTopK(k) {
  const counts = new Map()
  const heap = []
  return {
    heap,
    add(item) {
      counts.set(item, (counts.get(item) ?? 0) + 1)
    },
    top() {
      // Sorting every song each time is the slow way. Keep the heap instead.
      return [...counts]
        .sort((a, b) => b[1] - a[1])
        .slice(0, k)
        .map(([item, count]) => ({ item, count }))
    },
  }
}
`
