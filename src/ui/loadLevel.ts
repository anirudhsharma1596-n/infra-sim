import type { NodeTick } from '../engine/load/types.ts'

/** How a component is coping, in words and a mark as well as colour. */
export function loadLevel({ utilisation, rejected, up, of, down }: NodeTick) {
  const failed = { border: 'border-2 border-fail', text: 'text-fail' }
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
