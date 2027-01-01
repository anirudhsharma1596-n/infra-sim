import { LIMIT, script, WINDOW_MS, type LimiterAnswers } from '../../engine/labs/limiter.ts'
import { useAnswers } from '../../store/labStore.ts'
import { FunctionName, LabFrame } from './LabFrame.tsx'
import { Bars, Heading } from './parts.tsx'

const groups = [
  { title: 'Ana: 15 at once', keep: (i: number) => script[i]!.part === 'burst' },
  { title: 'Ben: 10, just after', keep: (i: number) => script[i]!.part === 'other' },
  { title: 'Ana: 10, three seconds on', keep: (i: number) => script[i]!.part === 'later' },
  { title: 'Cal: 9 at 4.999 s', keep: (i: number) => script[i]!.at === 4999 },
  { title: 'Cal: 10 at 5.001 s', keep: (i: number) => script[i]!.at === 5001 },
]

/** One mark for each call: filled if it got through, hollow if not. */
function Marks({ allowed }: { allowed: boolean[] }) {
  return (
    <span className="flex flex-wrap gap-0.5" aria-hidden="true">
      {allowed.map((ok, i) => (
        <span
          key={i}
          className={`size-3 rounded-sm border ${ok ? 'border-transparent' : 'border-muted'}`}
          style={ok ? { background: 'var(--series-1)' } : undefined}
        />
      ))}
    </span>
  )
}

function Picture() {
  const answers = useAnswers<LimiterAnswers>('rate-limiter')
  if (!answers) return <p className="text-muted">Run your code to see who gets through.</p>
  const { allowed } = answers

  const seconds = Array.from({ length: 10 }, (_, second) => ({
    label: `Second ${second + 1}`,
    value: script.filter(
      (call, i) =>
        call.part === 'steady' && allowed[i] && Math.floor(call.at / 1000) - 10 === second,
    ).length,
  }))

  return (
    <>
      <div className="flex flex-col gap-2">
        <Heading>Bursts</Heading>
        {groups.map((group) => {
          const marks = allowed.filter((_, i) => group.keep(i))
          return (
            <div key={group.title} data-testid="limiter-row">
              <p>
                {group.title}: {marks.filter(Boolean).length} of {marks.length} got through.
              </p>
              <Marks allowed={marks} />
            </div>
          )
        })}
        <p className="text-xs text-muted">Filled got through. Hollow was refused.</p>
      </div>
      <div className="flex flex-col gap-1">
        <Heading>Dee, asking 100 times a second</Heading>
        <Bars rows={seconds} most={Math.max(LIMIT * 2, ...seconds.map((row) => row.value))} />
      </div>
    </>
  )
}

export function LimiterLab() {
  return (
    <LabFrame id="rate-limiter" title="Rate limiter" signature="createLimiter(limit, windowMs)">
      <p>
        Each user may make {LIMIT} requests in any {WINDOW_MS / 1000} second. The rest are turned
        away, so that one user can’t take everything.
      </p>
      <p>
        Counting in fixed windows is easy, but a user can spend one window’s allowance at its very
        end and the next one’s straight after.
      </p>
      <p className="font-semibold">Your task: write <FunctionName>createLimiter</FunctionName> so that all six tests pass.</p>
      <Picture />
    </LabFrame>
  )
}
