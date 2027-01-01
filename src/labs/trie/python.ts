// The autocomplete lab in Python.
export const pythonStarter = `# A trie shares the start of words. Each node has next, a dict from a letter to
# the node below it, and weight: how often the word ending there is searched for,
# or None if no word ends there.
# suggest(prefix, k) gives the k most popular words that start with prefix.
class Node:
    def __init__(self):
        self.next = {}  # letter -> Node
        self.weight = None


class Trie:
    def __init__(self):
        self.root = Node()

    def add(self, word, weight):
        at = self.root
        for letter in word:
            if letter not in at.next:
                at.next[letter] = Node()
            at = at.next[letter]
        at.weight = weight

    def suggest(self, prefix, k):
        at = self.root
        for letter in prefix:
            at = at.next.get(letter)
            if at is None:
                return []
        found = []

        def visit(node, word):
            if node.weight is not None:
                found.append(word)
            for letter, below in node.next.items():
                visit(below, word + letter)

        visit(at, prefix)
        return found[:k]


def create_trie():
    return Trie()
`

export const pythonSolution = `# Gathers every word under the prefix, then sorts by weight.
class Node:
    def __init__(self):
        self.next = {}  # letter -> Node
        self.weight = None


class Trie:
    def __init__(self):
        self.root = Node()

    def add(self, word, weight):
        at = self.root
        for letter in word:
            if letter not in at.next:
                at.next[letter] = Node()
            at = at.next[letter]
        at.weight = weight

    def suggest(self, prefix, k):
        at = self.root
        for letter in prefix:
            at = at.next.get(letter)
            if at is None:
                return []
        found = []

        def visit(node, word):
            if node.weight is not None:
                found.append((node.weight, word))
            for letter, below in node.next.items():
                visit(below, word + letter)

        visit(at, prefix)
        found.sort(key=lambda each: each[0], reverse=True)
        return [word for _, word in found[:k]]


def create_trie():
    return Trie()
`
