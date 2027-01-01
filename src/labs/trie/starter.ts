/** Builds the trie, but suggests words in the order it happens to meet them. */
export const starter = `// A trie shares the start of words. Each node is
// { next: { a: node, ... }, weight: null }, and a node that ends a word keeps
// that word's weight: how often it is searched for.
// suggest(prefix, k) gives the k most popular words that start with prefix.
function createTrie() {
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
        if (from.weight !== null) found.push(word)
        for (const letter in from.next) visit(from.next[letter], word + letter)
      }
      visit(at, prefix)
      return found.slice(0, k)
    },
  }
}
`
