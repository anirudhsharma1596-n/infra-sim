/** Gathers every word under the prefix, then sorts by weight. */
export const solution = `function createTrie() {
  const node = () => ({ next: {}, weight: null })
  const root = node()
  return {
    root,
    add(word, weight) {
      let at = root
      for (const letter of word) at = at.next[letter] ??= node()
      at.weight = weight
    },
    suggest(prefix, k) {
      let at = root
      for (const letter of prefix) {
        at = at.next[letter]
        if (!at) return []
      }
      const found = []
      const visit = (from, word) => {
        if (from.weight !== null) found.push({ word, weight: from.weight })
        for (const letter in from.next) visit(from.next[letter], word + letter)
      }
      visit(at, prefix)
      return found
        .sort((a, b) => b.weight - a.weight)
        .slice(0, k)
        .map((item) => item.word)
    },
  }
}
`
