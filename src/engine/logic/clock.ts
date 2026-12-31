interface Sleeper {
  at: number
  wake: () => void
}

/**
 * Simulated time in milliseconds. It only moves when advance() is called, so
 * calls made together overlap and a slow run takes no longer in real life.
 */
export class VirtualClock {
  now = 0
  private sleepers: Sleeper[] = []

  sleep(ms: number): Promise<void> {
    return new Promise((wake) => this.sleepers.push({ at: this.now + ms, wake }))
  }

  /** Wakes whoever is due next. Returns false if nobody is asleep. */
  advance(): boolean {
    let next: Sleeper | undefined
    // Ties go to whoever went to sleep first.
    for (const sleeper of this.sleepers) if (!next || sleeper.at < next.at) next = sleeper
    if (!next) return false

    this.sleepers.splice(this.sleepers.indexOf(next), 1)
    this.now = next.at
    next.wake()
    return true
  }
}
