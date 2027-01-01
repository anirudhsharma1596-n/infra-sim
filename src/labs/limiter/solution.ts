/** A token bucket: holds up to limit tokens, and refills as time passes. */
export const solution = `function createLimiter(limit, windowMs) {
  const buckets = new Map()
  return {
    allow(userId, nowMs) {
      const bucket = buckets.get(userId) ?? { tokens: limit, at: nowMs }
      const refill = ((nowMs - bucket.at) / windowMs) * limit
      bucket.tokens = Math.min(limit, bucket.tokens + refill)
      bucket.at = nowMs
      buckets.set(userId, bucket)
      if (bucket.tokens < 1) return false
      bucket.tokens -= 1
      return true
    },
  }
}
`
