import type { NodeTick } from '../engine/load/types.ts'

/** How a component is coping, in words and a mark as well as colour. */
export function loadLevel(tick: NodeTick) {
  const { utilisation, rejected, queue, up, of, down, oldestS, limit } = tick
  const failed = { border: 'border-2 border-fail', text: 'text-fail' }
  // A queue is judged by what waits on it, and for how long. A stream also
  // turns away what its brokers can't take, which comes first.
  if (oldestS !== undefined && rejected < 1) {
    const waiting = `${Math.round(queue).toLocaleString('en-US')} waiting`
    if (oldestS >= 30) return { ...failed, label: `✗ ${waiting}: falling behind` }
    if (oldestS >= 5) return { border: 'border-2 border-warn', text: 'text-warn', label: `▲ ${waiting}` }
    return { border: 'border-2 border-pass', text: 'text-pass', label: `✓ ${waiting}` }
  }
  // A rate limiter holds requests back on purpose, so it is never "overloaded".
  if (limit) {
    const warn = { border: 'border-2 border-warn', text: 'text-warn' }
    if (down) return { ...failed, label: '✗ down' }
    if (rejected >= 1) {
      const refused = Math.round(rejected).toLocaleString('en-US')
      return { ...warn, label: `▲ refusing ${refused}/s` }
    }
    if (queue >= 1) {
      return { ...warn, label: `▲ ${Math.round(queue).toLocaleString('en-US')} waiting` }
    }
    const used = `${Math.round(utilisation * 100)}% of its limit`
    return { border: 'border-2 border-pass', text: 'text-pass', label: `✓ ${used}` }
  }
  const servers = up !== undefined && up < of! ? `, ${up} of ${of} up` : ''
  const busy = `${Math.round(utilisation * 100)}% busy${servers}`
  if (down) return { ...failed, label: '✗ down' }
  if (utilisation > 1) return { ...failed, label: `✗ ${busy}: overloaded` }
  if (rejected >= 1) return { ...failed, label: `✗ ${busy}: failing requests` }
  if (utilisation >= 0.7 || servers) {
    return { border: 'border-2 border-warn', text: 'text-warn', label: `▲ ${busy}` }
  }
  return { border: 'border-2 border-pass', text: 'text-pass', label: `✓ ${busy}` }
}
