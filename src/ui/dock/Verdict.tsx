// The answer to "does my design cope?", said first. Its colour repeats what the
// mark and the words already say.
const tones = {
  none: 'border-line text-muted',
  pass: 'border-pass bg-pass/10',
  warn: 'border-warn bg-warn/10',
  fail: 'border-fail bg-fail/10',
}

export type Tone = keyof typeof tones

export function Verdict({ tone, children }: { tone: Tone; children: string }) {
  return (
    <p aria-live="polite" className={`rounded-lg border px-3 py-2 font-medium ${tones[tone]}`}>
      {children}
    </p>
  )
}
