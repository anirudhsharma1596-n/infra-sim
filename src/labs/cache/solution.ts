/** Least recently used: a Map remembers the order its keys went in. */
export const solution = `function createCache(capacity) {
  const items = new Map()
  return {
    get(key) {
      if (!items.has(key)) return undefined
      const value = items.get(key)
      // Put back at the end: it is now the most recently used.
      items.delete(key)
      items.set(key, value)
      return value
    },
    set(key, value) {
      items.delete(key)
      if (items.size >= capacity) items.delete(items.keys().next().value)
      items.set(key, value)
    },
  }
}
`
