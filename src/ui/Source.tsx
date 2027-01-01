import type { Fact } from '../catalog/facts/types.ts'

/** Who wrote each page a number can come from, by the start of its address. */
const publishers: Record<string, string> = {
  'https://www.mongodb.com/': 'MongoDB',
  'https://cassandra.apache.org/': 'Apache Cassandra',
  'https://docs.opensearch.org/': 'OpenSearch',
  'https://github.com/pgvector/': 'pgvector',
}

const publisher = (source: string) =>
  Object.entries(publishers).find(([start]) => source.startsWith(start))?.[1] ?? 'AWS'

/** Where a number came from: the official page and the date it was read, or "estimate". */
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
      {publisher(source)}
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
