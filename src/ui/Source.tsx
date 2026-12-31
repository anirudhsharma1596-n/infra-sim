import type { Fact } from '../catalog/facts/types.ts'

/** Where a number came from: AWS's page and the date it was read, or "estimate". */
export function Source({
  source,
  estimate,
  checkedOn,
  note,
}: Omit<Fact, 'value' | 'checkedOn'> & { checkedOn?: string | null }) {
  const link = source && (
    <a
      className="underline underline-offset-2 hover:text-ink"
      href={source}
      target="_blank"
      rel="noreferrer"
    >
      AWS
    </a>
  )
  return (
    <span className="text-xs text-muted" title={note}>
      {estimate ? (
        <>
          <span className="rounded border border-line px-1">estimate</span>
          {link && <> based on {link}</>}
        </>
      ) : (
        <>
          {link}
          {checkedOn && `, checked ${checkedOn}`}
        </>
      )}
    </span>
  )
}
