/** One hash for each item, so far too many wrong answers. */
export const starter = `// Remember which items were added, using only size bits.
// bits holds size numbers, each 0 or 1. hash(text) gives a number up to 4294967295.
// has(item) may wrongly say yes, but must never wrongly say no.
function createFilter(size, hashes) {
  const bits = new Array(size).fill(0)
  return {
    bits,
    add(item) {
      bits[hash(item) % size] = 1
    },
    has(item) {
      return bits[hash(item) % size] === 1
    },
  }
}
`
