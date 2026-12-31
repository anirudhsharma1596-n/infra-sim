export const count = (value: number) => Math.round(value).toLocaleString('en-US')

export function time(ms: number | null): string {
  if (ms === null) return '—'
  // The space doesn't break, so a value never wraps away from its unit.
  return ms < 1000 ? `${Math.round(ms)}\u00a0ms` : `${(ms / 1000).toFixed(1)}\u00a0s`
}

export const money = (usd: number) =>
  `$${usd.toLocaleString('en-US', {
    minimumFractionDigits: usd > 0 && usd < 100 ? 2 : 0,
    maximumFractionDigits: usd > 0 && usd < 100 ? 2 : 0,
  })}`

/** An availability, with enough decimals to tell 99.9% from 99.99%. */
export const nines = (share: number) => `${(share * 100).toFixed(share >= 0.9999 ? 3 : 2)}%`

/** How long something may be down in a 30-day month. */
export function outage(share: number): string {
  const minutes = (1 - share) * 30 * 24 * 60
  if (minutes < 60) return `${minutes.toFixed(minutes < 10 ? 1 : 0)}\u00a0min`
  return `${(minutes / 60).toFixed(1)}\u00a0h`
}

export function percent(share: number): string {
  if (share === 0) return '0%'
  if (share < 0.001) return '<0.1%'
  return `${(share * 100).toFixed(share < 0.1 ? 1 : 0)}%`
}
