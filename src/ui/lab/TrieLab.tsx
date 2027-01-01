import { useState } from 'react'
import { SUGGESTIONS, words, type TrieAnswers } from '../../engine/labs/trie.ts'
import { useAnswers } from '../../store/labStore.ts'
import { LabFrame } from './LabFrame.tsx'
import { Heading } from './parts.tsx'

const ACROSS = 34
const DOWN = 40

/** Places each node: the ends of branches side by side, parents over them. */
function layout(nodes: TrieAnswers['nodes']) {
  const paths = nodes.map(([path]) => path).sort()
  const across = new Map<string, number>()
  let leaves = 0
  const place = (path: string): number => {
    const under = paths.filter(
      (other) => other.length === path.length + 1 && other.startsWith(path),
    )
    const x = under.length
      ? under.reduce((sum, child) => sum + place(child), 0) / under.length
      : leaves++
    across.set(path, x)
    return x
  }
  place('')
  const depth = Math.max(0, ...paths.map((path) => path.length))
  return { paths, across, width: Math.max(1, leaves) * ACROSS, height: (depth + 1) * DOWN }
}

function Tree({ nodes, typed }: { nodes: TrieAnswers['nodes']; typed: string }) {
  const { paths, across, width, height } = layout(nodes)
  const weights = new Map(nodes)
  const at = (path: string) => ({
    x: (across.get(path) ?? 0) * ACROSS + ACROSS / 2,
    y: path.length * DOWN + 14,
  })
  const onPath = (path: string) => path !== '' && typed.startsWith(path)

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full"
      role="img"
      aria-label={`Your trie, with ${paths.length} nodes.`}
    >
      {paths.map((path) => {
        const from = at(path.slice(0, -1))
        const to = at(path)
        return (
          <line
            key={path}
            x1={from.x}
            y1={from.y}
            x2={to.x}
            y2={to.y}
            stroke={onPath(path) ? 'var(--ink)' : 'var(--line)'}
            strokeWidth={onPath(path) ? 2.5 : 1.5}
          />
        )
      })}
      {['', ...paths].map((path) => {
        const { x, y } = at(path)
        const weight = weights.get(path)
        return (
          <g key={path || 'root'}>
            <circle
              cx={x}
              cy={y}
              r={11}
              fill="var(--surface)"
              stroke={onPath(path) ? 'var(--ink)' : 'var(--muted)'}
              strokeWidth={typeof weight === 'number' ? 3 : 1}
            />
            <text x={x} y={y + 4} textAnchor="middle" fontSize={12} fill="var(--ink)">
              {path.at(-1)}
            </text>
            {typeof weight === 'number' && (
              <text x={x} y={y + 22} textAnchor="middle" fontSize={10} fill="var(--muted)">
                {weight}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

function Picture() {
  const answers = useAnswers<TrieAnswers>('autocomplete')
  const [typed, setTyped] = useState('ca')
  if (!answers) return <p className="text-muted">Run your code to see your trie.</p>
  const found = answers.results.find(([prefix]) => prefix === typed)?.[1] ?? []

  return (
    <>
      <label className="flex flex-col items-start gap-0.5 text-xs text-muted">
        Type the start of a word
        <input
          className="rounded-md border border-line bg-surface px-2 py-1 text-sm text-ink"
          value={typed}
          maxLength={20}
          spellCheck={false}
          onChange={(event) => setTyped(event.target.value.toLowerCase())}
        />
      </label>
      <p data-testid="suggestions" aria-live="polite">
        {found.length ? `Your code suggests: ${found.join(', ')}.` : 'Your code suggests nothing.'}
      </p>
      <div className="flex flex-col gap-1">
        <Heading>Your trie</Heading>
        <Tree nodes={answers.nodes} typed={typed} />
        <p className="text-xs text-muted">
          A thick ring ends a word, and the number is how often it is searched for.
        </p>
      </div>
    </>
  )
}

export function TrieLab() {
  return (
    <LabFrame id="autocomplete" title="Autocomplete" signature="createTrie()">
      <p>
        As someone types, suggest the {SUGGESTIONS} most popular searches that start that way. There
        are {words.length} to choose from: {words.map(([word]) => word).join(', ')}.
      </p>
      <p>
        A trie is a tree with one letter on each step, so words that start alike share a branch.
        Finding them means walking the letters typed, then looking only below that point.
      </p>
      <p className="font-semibold">Your task: build the trie and put the popular words first.</p>
      <Picture />
    </LabFrame>
  )
}
