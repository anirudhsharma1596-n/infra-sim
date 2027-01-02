// Which screen is showing. It lives in the address, so reload and Back work.
import { useSyncExternalStore } from 'react'
import { labIds, type LabId } from '../../engine/labs/index.ts'
import type { ScenarioId } from '../../scenarios/index.ts'

/** The Problems page, a challenge's canvas, a lab, or the DSA canvas. */
export type Route = 'problems' | ScenarioId | LabId | 'dsa'

const addresses: Record<Route, string> = {
  problems: '#/',
  streaming: '#/streaming',
  shortener: '#/shortener',
  shop: '#/shop',
  orders: '#/orders',
  tickets: '#/tickets',
  payments: '#/payments',
  clicks: '#/clicks',
  livechat: '#/livechat',
  chatbot: '#/chatbot',
  blank: '#/blank',
  dsa: '#/dsa',
  ...(Object.fromEntries(labIds.map((id) => [id, `#/lab/${id}`])) as Record<LabId, string>),
}

export const parseRoute = (hash: string): Route =>
  (Object.keys(addresses) as Route[]).find((route) => addresses[route] === hash) ?? 'problems'

export const hrefOf = (route: Route) => addresses[route]

/** The screen that shows a challenge's canvas. */
export const canvasRoute = (scenarioId: string): Route =>
  scenarioId in addresses ? (scenarioId as Route) : 'problems'

export function goTo(route: Route) {
  window.location.hash = hrefOf(route)
}

function subscribe(onChange: () => void) {
  window.addEventListener('hashchange', onChange)
  return () => window.removeEventListener('hashchange', onChange)
}

export const useRoute = () =>
  useSyncExternalStore(subscribe, () => parseRoute(window.location.hash))
