import { useMemo } from 'react'
import {
  CAPACITY,
  compared,
  hitRatio,
  KEYS,
  SCAN_WINDOW,
  WINDOW,
  type CacheAnswers,
} from '../../engine/labs/cache.ts'
import { useAnswers } from '../../store/labStore.ts'
import { TimeChart } from '../charts/TimeChart.tsx'
import { percent } from '../format.ts'
import { LabFrame } from './LabFrame.tsx'
import { Bars, Heading } from './parts.tsx'

const count = (value: number) => value.toLocaleString('en-US')

function Picture() {
  const answers = useAnswers<CacheAnswers>('cache-eviction')
  const others = useMemo(() => compared(), [])
  const yours = answers?.windows
  const line = (name: string) => others.find((other) => other.name === name)!.windows

  const rows = [
    ...others.map((other) => ({
      label: other.name,
      value: other.ratio,
      text: percent(other.ratio),
      color: 'var(--muted)',
    })),
    ...(yours
      ? [{ label: 'Yours', value: hitRatio(yours), text: percent(hitRatio(yours)) }]
      : []),
  ]
  const windows = line('Least recently used').map((hits, i) => ({
    window: i + 1,
    lru: (hits / WINDOW) * 100,
    lfu: (line('Least often used')[i]! / WINDOW) * 100,
    yours: yours ? (yours[i]! / WINDOW) * 100 : null,
  }))

  return (
    <>
      <div className="flex flex-col gap-1">
        <Heading>Reads answered from the cache</Heading>
        <Bars rows={rows} most={0.6} testId="cache-ratio" />
      </div>
      <TimeChart
        title={`Hit ratio, each ${count(WINDOW)} reads`}
        data={windows}
        x="window"
        xName="Part"
        format={(value) => `${Math.round(value)}%`}
        series={[
          ...(yours ? [{ key: 'yours', name: 'Yours', color: 'var(--series-1)' }] : []),
          { key: 'lru', name: 'Least recently used', color: 'var(--series-2)' },
          { key: 'lfu', name: 'Least often used', color: 'var(--series-3)' },
        ]}
      />
      <p className="text-xs text-muted">
        Part {SCAN_WINDOW + 1} is a job reading {count(WINDOW)} old pages once each. Watch which
        caches lose what they had.
      </p>
    </>
  )
}

export function CacheLab() {
  return (
    <LabFrame id="cache-eviction" title="Cache eviction" signature="createCache(capacity)">
      <p>
        A cache has room for {CAPACITY} pages out of {count(KEYS)}. Some pages are asked for far
        more often than others. When the cache is full, what should go?
      </p>
      <p>
        What you keep decides how many reads reach the database. A Cache box on the canvas can run
        your code: select it and set Eviction to “Your code”.
      </p>
      <p className="font-semibold">Your task: beat “first in, first out” without holding more.</p>
      <Picture />
    </LabFrame>
  )
}
