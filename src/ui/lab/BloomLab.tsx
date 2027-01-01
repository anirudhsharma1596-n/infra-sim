import {
  ADDED,
  expectedWrong,
  HASHES,
  OTHERS,
  SIZE,
  type BloomAnswers,
} from '../../engine/labs/bloom.ts'
import { useAnswers } from '../../store/labStore.ts'
import { LabFrame } from './LabFrame.tsx'
import { Heading } from './parts.tsx'

const count = (value: number) => value.toLocaleString('en-US')
const ACROSS = 32

function Picture() {
  const answers = useAnswers<BloomAnswers>('bloom-filter')
  if (!answers) return <p className="text-muted">Run your code to see which bits get set.</p>
  const set = answers.bits.filter(Boolean).length

  return (
    <div className="flex flex-col gap-1">
      <Heading>The bits, after adding {ADDED} users</Heading>
      <svg
        viewBox={`0 0 ${ACROSS * 8} ${Math.ceil(SIZE / ACROSS) * 8}`}
        className="w-full max-w-xs"
        role="img"
        aria-label={`${count(set)} of ${count(SIZE)} bits are set.`}
      >
        {answers.bits.map((bit, i) => (
          <rect
            key={i}
            x={(i % ACROSS) * 8 + 0.5}
            y={Math.floor(i / ACROSS) * 8 + 0.5}
            width={7}
            height={7}
            rx={1}
            fill={bit ? 'var(--series-1)' : 'var(--grid)'}
          />
        ))}
      </svg>
      <p data-testid="bits-set">
        {count(set)} of {count(SIZE)} bits are set. Then {count(OTHERS)} users who were never added
        were asked about, and it wrongly said yes to {count(answers.wrongYes)}.
      </p>
    </div>
  )
}

export function BloomLab() {
  return (
    <LabFrame id="bloom-filter" title="Bloom filter" signature="createFilter(size, hashes)">
      <p>
        Has this user been seen before? Keeping every name takes room. A Bloom filter keeps only{' '}
        {count(SIZE)} bits: adding a name sets a few of them, chosen by hashing.
      </p>
      <p>
        Asking looks at the same bits. If any is 0 the name was never added. If all are 1 it
        probably was, but other names may have set them. Databases use this to skip files that
        can’t hold a key.
      </p>
      <p className="font-semibold">
        Your task: use {HASHES} bits for each name, so that wrong yeses stay near{' '}
        {count(expectedWrong)} in {count(OTHERS)}.
      </p>
      <Picture />
    </LabFrame>
  )
}
