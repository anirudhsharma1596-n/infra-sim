// Which screen is showing. It lives in the address, so reload and Back work.
import { useSyncExternalStore } from 'react'
import { labIds, type LabId } from '../../engine/labs/index.ts'

type CanvasRoute = 'canvas' | 'shortener' | 'shop' | 'chatbot' | 'blank'
export type Route = CanvasRoute | LabId

const addresses: Record<Route, string> = {
  canvas: '#/',
  shortener: '#/shortener',
  shop: '#/shop',
  chatbot: '#/chatbot',
  blank: '#/blank',
  ...(Object.fromEntries(labIds.map((id) => [id, `#/lab/${id}`])) as Record<LabId, string>),
}

export const parseRoute = (hash: string): Route =>
  (Object.keys(addresses) as Route[]).find((route) => addresses[route] === hash) ?? 'canvas'

export const hrefOf = (route: Route) => addresses[route]

/** The screen that shows a challenge's canvas. The streaming service is the first. */
export const canvasRoute = (scenarioId: string): Route =>
  scenarioId !== 'canvas' && scenarioId in addresses ? (scenarioId as Route) : 'canvas'

export function goTo(route: Route) {
  window.location.hash = hrefOf(route)
}

function subscribe(onChange: () => void) {
  window.addEventListener('hashchange', onChange)
  return () => window.removeEventListener('hashchange', onChange)
}

export const useRoute = () =>
  useSyncExternalStore(subscribe, () => parseRoute(window.location.hash))
