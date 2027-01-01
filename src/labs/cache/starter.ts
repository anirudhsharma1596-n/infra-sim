/** Keeps nothing. */
export const starter = `// Make a cache that holds at most capacity keys.
// get(key) gives the value, or undefined if it isn't held.
// set(key, value) stores it, dropping something else if the cache is full.
function createCache(capacity) {
  return {
    get(key) {
      return undefined
    },
    set(key, value) {},
  }
}
`
