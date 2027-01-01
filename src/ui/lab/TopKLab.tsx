import { useState } from 'react'
import { K, plays, type Entry, type TopKAnswers } from '../../engine/labs/topk.ts'
import { useAnswers } from '../../store/labStore.ts'
import { LabFrame } from './LabFrame.tsx'
import { Heading } from './parts.tsx'

const count = (value: number) => value.toLocaleString('en-US')

/** The first five places of a heap drawn as the tree it stands for. */
const PLACES = [
  [200, 24],
  [100, 84],
  [300, 84],
  [50, 144],
  [150, 144],
] as const

function Heap({ heap }: { heap: Entry[] }) {
  const shown = heap.slice(0, PLACES.length)
  return (
    <svg
      viewBox="0 0 400 176"
      className="w-full max-w-md"
      role="img"
      aria-label={`The heap, from the top: ${shown.map((item) => `${item.item} with ${item.count}`).join(', ')}.`}
    >
      {shown.map((_, i) => {
        if (i === 0) return null
        const [x, y] = PLACES[i]!
        const [px, py] = PLACES[(i - 1) >> 1]!
        return <line key={i} x1={px} y1={py} x2={x} y2={y} stroke="var(--line)" strokeWidth={1.5} />
      })}
      {shown.map((item, i) => {
        const [x, y] = PLACES[i]!
        return (
          <g key={i}>
            <rect
              x={x - 44}
              y={y - 18}
              width={88}
              height={36}
              rx={8}
              fill="var(--surface)"
              stroke="var(--muted)"
            />
            <text x={x} y={y - 3} textAnchor="middle" fontSize={11} fill="var(--ink)">
              {item.item}
            </text>
            <text x={x} y={y + 12} textAnchor="middle" fontSize={11} fill="var(--muted)">
              {item.count} plays
            </text>
          </g>
        )
      })}
    </svg>
  )
}

function Picture() {
  const answers = useAnswers<TopKAnswers>('top-k')
  const [shown, setShown] = useState(3)
  if (!answers) return <p className="text-muted">Run your code to see your list and heap.</p>
  const point = answers.checkpoints[shown]!
  const played = ((shown + 1) * plays.length) / answers.checkpoints.length

  return (
    <>
      <label className="flex items-center gap-2">
        <span className="whitespace-nowrap">After {count(played)} plays</span>
        <input
          type="range"
          className="min-w-0 flex-1"
          min={0}
          max={answers.checkpoints.length - 1}
          value={shown}
          onChange={(event) => setShown(Number(event.target.value))}
        />
      </label>
      <div className="flex flex-col gap-1">
        <Heading>Your list</Heading>
        <ol className="list-decimal pl-5">
          {point.top.map((item) => (
            <li key={item.item} data-testid="top-song">
              {item.item}: {count(item.count)} plays
            </li>
          ))}
        </ol>
      </div>
      <div className="flex flex-col gap-1">
        <Heading>Your heap</Heading>
        {point.heap.length ? (
          <Heap heap={point.heap} />
        ) : (
          <p className="text-muted">It is empty.</p>
        )}
      </div>
    </>
  )
}

export function TopKLab() {
  return (
    <LabFrame id="top-k" title="Top K with a heap" signature="createTopK(k)">
      <p>
        Which {K} songs are played most, as the plays come in? There are 200 songs and{' '}
        {count(plays.length)} plays, and near the end a new song takes off.
      </p>
      <p>
        Sorting every song each time someone looks is slow. A min-heap of just {K} keeps the weakest
        of the leaders on top: a song only has to beat that one to get in.
      </p>
      <p className="font-semibold">Your task: keep the {K} leaders in a heap.</p>
      <Picture />
    </LabFrame>
  )
}
