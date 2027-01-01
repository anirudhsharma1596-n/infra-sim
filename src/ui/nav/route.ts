// Which screen is showing. It lives in the address, so reload and Back work.
import { useSyncExternalStore } from 'react'

export type Route = 'canvas' | 'blank' | 'consistent-hashing'

const addresses: Record<Route, string> = {
  canvas: '#/',
  blank: '#/blank',
  'consistent-hashing': '#/lab/consistent-hashing',
}

export const parseRoute = (hash: string): Route =>
  (Object.keys(addresses) as Route[]).find((route) => addresses[route] === hash) ?? 'canvas'

export const hrefOf = (route: Route) => addresses[route]

/** The screen that shows a challenge's canvas. */
export const canvasRoute = (scenarioId: string): Route =>
  scenarioId === 'blank' ? 'blank' : 'canvas'

export function goTo(route: Route) {
  window.location.hash = hrefOf(route)
}

function subscribe(onChange: () => void) {
  window.addEventListener('hashchange', onChange)
  return () => window.removeEventListener('hashchange', onChange)
}

export const useRoute = () =>
  useSyncExternalStore(subscribe, () => parseRoute(window.location.hash))
