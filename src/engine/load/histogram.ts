// Latencies, kept as counts in bins 1% apart. Percentiles come out within 1%
// without storing every sample.

const SMALLEST = 0.1
const STEP = Math.log(1.01)
/** Up to about 200 seconds. */
const BINS = 1460

export class Histogram {
  private bins = new Float64Array(BINS)
  private total = 0
  private sum = 0

  add(ms: number, weight = 1): void {
    const bin = ms <= SMALLEST ? 0 : Math.ceil(Math.log(ms / SMALLEST) / STEP)
    this.bins[Math.min(bin, BINS - 1)]! += weight
    this.total += weight
    this.sum += ms * weight
  }

  mean(): number | null {
    return this.total ? this.sum / this.total : null
  }

  percentile(share: number): number | null {
    if (!this.total) return null
    let seen = 0
    for (let bin = 0; bin < BINS; bin++) {
      seen += this.bins[bin]!
      // The middle of the bin.
      if (seen >= share * this.total) return SMALLEST * Math.exp((bin - 0.5) * STEP)
    }
    return SMALLEST * Math.exp(BINS * STEP)
  }

  latency() {
    return {
      p50Ms: this.percentile(0.5),
      p95Ms: this.percentile(0.95),
      p99Ms: this.percentile(0.99),
    }
  }
}
