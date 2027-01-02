// A Kafka topic: events are added to the end of one of its partitions, and each
// reader keeps its own place in every partition.
import { hash } from '../hash.ts'

export interface StreamEvent {
  key: string | null
  value: unknown
  partition: number
  offset: number
}

/** The next event a reader hasn't got through. */
export interface Next<Extra> {
  event: StreamEvent
  extra: Extra
}

/**
 * `extra` is whatever the caller wants back with an event. `firstOffset` lets
 * two runs of a profile have events that can be told apart.
 */
export function createStream<Extra>(partitions: number, firstOffset = 0) {
  const count = Math.max(1, Math.floor(partitions))
  const log: { event: StreamEvent; extra: Extra; sent: number }[][] = Array.from(
    { length: count },
    () => [],
  )
  /** How many of each partition's events each reader has got through. */
  const places = new Map<string, number[]>()
  /** Events without a key take the partitions in turn. */
  let keyless = 0
  let written = 0

  const placesOf = (reader: string) => {
    let found = places.get(reader)
    if (!found) places.set(reader, (found = log.map(() => 0)))
    return found
  }

  return {
    write(key: string | null, value: unknown, extra: Extra): StreamEvent {
      const partition = key === null ? keyless++ % count : hash(key) % count
      const held = log[partition]!
      const event = { key, value, partition, offset: firstOffset + held.length }
      held.push({ event, extra, sent: written++ })
      return event
    },
    /**
     * The partitions with something this reader hasn't got through. Partitions
     * are read side by side, in no order one can count on, so the one with the
     * newest event is done first: code that needs an order across them fails.
     */
    unread(reader: string): number[] {
      const at = placesOf(reader)
      return log
        .flatMap((held, partition) => (at[partition]! < held.length ? [partition] : []))
        .sort((a, b) => log[b]!.at(-1)!.sent - log[a]!.at(-1)!.sent)
    },
    next(reader: string, partition: number): Next<Extra> | undefined {
      return log[partition]![placesOf(reader)[partition]!]
    },
    /** The reader got through the event, so it moves on. */
    done(reader: string, partition: number): void {
      placesOf(reader)[partition]!++
    },
    /** Every reader starts again from the oldest event. */
    rewind: () => places.clear(),
  }
}
