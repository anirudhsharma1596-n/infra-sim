/** Any limit, latency or price, together with where it came from. */
export interface Fact {
  value: number
  source: string | null
  checkedOn: string | null
  estimate: boolean
  /** Anything to know about it, such as how the source puts it. */
  note?: string
}

/** When the official figures were read. */
const CHECKED = '2027-01-01'

/** A figure with no official source. The app must label it "estimate". */
export const guess = (value: number, note?: string): Fact => ({
  value,
  source: null,
  checkedOn: null,
  estimate: true,
  ...(note && { note }),
})

/** A figure read on an official page or price list. */
export const official = (value: number, source: string, note?: string): Fact => ({
  value,
  source,
  checkedOn: CHECKED,
  estimate: false,
  ...(note && { note }),
})

/** Worked out from a source that doesn't quite say it, so still an estimate. */
export const near = (value: number, source: string, note: string): Fact => ({
  value,
  source,
  checkedOn: CHECKED,
  estimate: true,
  note,
})
