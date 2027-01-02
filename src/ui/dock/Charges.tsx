// What the payment provider did: each charge a test asked for, and over a load
// run, how many customers were charged twice.
import { chargesOf, type Charged } from '../../engine/logic/payment.ts'
import type { RequestRun } from '../../engine/logic/types.ts'
import { paymentTotals } from '../../engine/load/soFar.ts'
import type { Tick } from '../../engine/load/types.ts'
import { count } from '../format.ts'

/** A list longer than this says how many more there were. */
const SHOWN = 10

function outcome({ result, again, lost }: Charged): string {
  if (result === 'declined') return 'declined'
  if (result === 'failed') return 'failed, nothing taken'
  const what =
    result === 'repeat' ? 'same key, nothing new taken' : again ? 'charged again' : 'paid'
  return lost ? `${what}, but the answer was lost` : what
}

const whatFor = ({ order, amount }: Charged) =>
  [order === undefined ? 'no order' : `order ${order}`, amount].filter((item) => item !== undefined)

export function TestCharges({ run }: { run: RequestRun }) {
  const charges = [run, ...(run.others ?? [])].flatMap(chargesOf)
  if (charges.length === 0) return null

  return (
    <div className="text-xs" data-testid="charges">
      <p className="text-muted">Payments:</p>
      <ul>
        {charges.slice(0, SHOWN).map((charge, i) => (
          // A mark and words, so a second charge doesn't depend on colour.
          <li key={i} className={charge.again ? 'font-semibold text-fail' : ''}>
            {charge.again && <span aria-hidden="true">✗ </span>}
            <code>{whatFor(charge).join(' · ')}</code> {outcome(charge)}
          </li>
        ))}
      </ul>
      {charges.length > SHOWN && (
        <p className="text-muted">and {count(charges.length - SHOWN)} more.</p>
      )}
    </div>
  )
}

/** The money over these seconds of a load run. */
export function LoadPayments({ ticks }: { ticks: Tick[] }) {
  const money = paymentTotals(ticks)
  if (!money) return null
  const twice = Math.round(money.twice)
  const toldFailed = Math.round(money.toldFailed)

  return (
    <p data-testid="payments">
      <span className="font-semibold">Payments:</span> {count(money.charged)} customers charged ·{' '}
      {twice ? (
        <span className="font-semibold text-fail">✗ {count(twice)} charged twice</span>
      ) : (
        'none charged twice'
      )}
      {toldFailed > 0 && (
        <>
          {' · '}
          <span className="font-semibold text-fail">
            ✗ {count(toldFailed)} charged but told it failed
          </span>
        </>
      )}
    </p>
  )
}
