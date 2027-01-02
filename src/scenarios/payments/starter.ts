// The checkout as it is when the challenge starts. It tries again when a payment
// goes wrong, and so sometimes takes the money twice.
import type { ComponentType } from '../../catalog/types.ts'

export const starterCode: Partial<Record<ComponentType, string>> = {
  'app-server': `async function handle(req, send, memory) {
  if (req.path !== '/pay') return { status: 404, body: 'Not found' }

  // The payment company fails now and then, so we try up to three times.
  let paid
  for (let tries = 1; tries <= 3; tries++) {
    paid = await send('pay', { op: 'charge', order: req.order, amount: req.amount })
    if (paid.status === 200) break
  }
  if (paid.status !== 200) return paid

  await send('db', { op: 'put', key: 'order:' + req.order, value: { status: 'paid' } })
  return { status: 200, body: { status: 'paid' } }
}
`,

  'api-gateway': `async function handle(req, send, memory) {
  return await send('app', req)
}
`,
}

export const pythonStarterCode: Partial<Record<ComponentType, string>> = {
  'app-server': `async def handle(req, send, memory):
    if req['path'] != '/pay':
        return {'status': 404, 'body': 'Not found'}

    # The payment company fails now and then, so we try up to three times.
    paid = None
    for tries in range(3):
        charge = {'op': 'charge', 'order': req['order'], 'amount': req['amount']}
        paid = await send('pay', charge)
        if paid['status'] == 200:
            break
    if paid['status'] != 200:
        return paid

    value = {'status': 'paid'}
    await send('db', {'op': 'put', 'key': 'order:' + req['order'], 'value': value})
    return {'status': 200, 'body': {'status': 'paid'}}
`,

  'api-gateway': `async def handle(req, send, memory):
    return await send('app', req)
`,
}
