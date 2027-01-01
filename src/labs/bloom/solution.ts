/** One bit for each of several hashes; yes only if all of them are set. */
export const solution = `function createFilter(size, hashes) {
  const bits = new Array(size).fill(0)
  const places = (item) =>
    Array.from({ length: hashes }, (_, i) => hash(i + ':' + item) % size)
  return {
    bits,
    add(item) {
      for (const place of places(item)) bits[place] = 1
    },
    has(item) {
      return places(item).every((place) => bits[place] === 1)
    },
  }
}
`
