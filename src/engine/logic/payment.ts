// The payment provider: another company's service, which can say no, fail, or
// take the money and then lose the answer on its way back.
import { components } from '../../catalog/index.ts'
import type { Call, Charge, RequestRun, SimResponse } from './types.ts'

/** Whether something goes wrong this time. */
export type Happens = (what: 'declined' | 'lost') => boolean

interface Order {
  order?: string
  amount?: number
  key?: string
}

/** The charge a message asks for, or null if it isn't one. */
export function orderOf(message: unknown): Order | null {
  const { op, order, amount, key } = (message ?? {}) as Record<string, unknown>
  if (op !== 'charge') return null
  return {
    ...(order !== undefined &&
      order !== null && {
        order: typeof order === 'object' ? JSON.stringify(order) : String(order),
      }),
    ...(typeof amount === 'number' && { amount }),
    ...(typeof key === 'string' && key !== '' && { key }),
  }
}

/** What goes in the list: the order, and whether a key came with it. */
export const chargeOf = ({ order, amount, key }: Order, result: Charge['result']): Charge => ({
  ...(order !== undefined && { order }),
  ...(amount !== undefined && { amount }),
  result,
  ...(key !== undefined && { key }),
})

/** What one provider remembers: the keys it has seen, and who it has charged. */
export function createProvider() {
  const keys = new Map<string, { order?: string; amount?: number; paid: boolean }>()
  const paid = new Set<string>()
  /** Requests that have paid without saying for which order. */
  const unnamed = new WeakSet<object>()

  /** `request` is whatever stands for the one being dealt with. */
  return function ask(
    message: unknown,
    happens: Happens,
    request: object,
  ): { response: SimResponse; charge?: Charge } {
    const asked = orderOf(message)
    if (!asked) {
      const { messages } = components.payment
      return { response: { status: 400, body: `Payment provider understands ${messages![0]}` } }
    }
    const { order, amount, key } = asked
    const seen = key === undefined ? undefined : keys.get(key)
    if (seen && (seen.order !== order || seen.amount !== amount)) {
      const body = { error: `The key ${key} was already used for another payment` }
      return { response: { status: 409, body } }
    }

    // The same key again is the same payment: answered, and nothing new taken.
    const taken = seen ? seen.paid : !happens('declined')
    if (key !== undefined) keys.set(key, { order, amount, paid: taken })
    const charge = chargeOf(asked, seen ? 'repeat' : taken ? 'paid' : 'declined')
    if (!taken) {
      return { response: { status: 402, body: { paid: false, reason: 'declined' } }, charge }
    }
    if (!seen) {
      // Without an order, only a second go in the same request can be told.
      if (order === undefined ? unnamed.has(request) : paid.has(order)) charge.again = true
      if (order === undefined) unnamed.add(request)
      else paid.add(order)
    }
    if (happens('lost')) {
      charge.lost = true
      return { response: { status: 504, body: { error: 'No answer came back' } }, charge }
    }
    return { response: { status: 200, body: { paid: true } }, charge }
  }
}

export type Provider = ReturnType<typeof createProvider>

export type Charged = Charge & { component: string }

/** Every charge asked for while a request was dealt with, in order. */
export function chargesOf(run: Pick<RequestRun, 'trace' | 'caughtUp'>): Charged[] {
  const found: Charged[] = []
  const walk = (call: Call) => {
    if (call.charge) found.push({ component: call.component, ...call.charge })
    call.calls.forEach(walk)
  }
  run.caughtUp?.forEach(walk)
  walk(run.trace)
  return found
}
