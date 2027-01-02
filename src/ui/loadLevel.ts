import type { ComponentType } from '../catalog/types.ts'
import type { NodeTick } from '../engine/load/types.ts'

/** How a component is coping, in words and a mark as well as colour. */
export function loadLevel(tick: NodeTick, type?: ComponentType) {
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
  const calls = (value: number) => Math.round(value).toLocaleString('en-US')
  // A circuit breaker is never busy: what matters is whether calls get through.
  if (tick.breaker) {
    const warn = { border: 'border-2 border-warn', text: 'text-warn' }
    if (tick.breaker === 'open') return { ...warn, label: `▲ open: refusing ${calls(rejected)}/s` }
    if (tick.breaker === 'half-open') return { ...warn, label: '▲ half-open: trying a few' }
    const passing = `✓ closed: passing ${calls(tick.arrivals)}/s`
    return { border: 'border-2 border-pass', text: 'text-pass', label: passing }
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
  // How much is still being sent to a provider that is down is worth seeing.
  if (down && type === 'payment') {
    return { ...failed, label: `✗ down: sent ${calls(tick.arrivals)}/s` }
  }
  if (down) return { ...failed, label: '✗ down' }
  if (utilisation > 1) return { ...failed, label: `✗ ${busy}: overloaded` }
  // A payment company that fails some calls is not a fault in the design.
  if (rejected >= 1 && type === 'payment') {
    const some = Math.round(rejected).toLocaleString('en-US')
    return { border: 'border-2 border-warn', text: 'text-warn', label: `▲ failing ${some}/s` }
  }
  if (rejected >= 1) return { ...failed, label: `✗ ${busy}: failing requests` }
  if (utilisation >= 0.7 || servers) {
    return { border: 'border-2 border-warn', text: 'text-warn', label: `▲ ${busy}` }
  }
  return { border: 'border-2 border-pass', text: 'text-pass', label: `✓ ${busy}` }
}
