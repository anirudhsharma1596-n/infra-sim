/** A fixed window, which lets twice the limit through where two windows meet. */
export const starter = `// Let each user make at most limit requests in any windowMs milliseconds.
// allow(userId, nowMs) gives true to let the request through.
function createLimiter(limit, windowMs) {
  const windows = new Map()
  return {
    allow(userId, nowMs) {
      // Counts each user's requests in the current window.
      const window = Math.floor(nowMs / windowMs)
      let seen = windows.get(userId)
      if (!seen || seen.window !== window) {
        seen = { window, count: 0 }
        windows.set(userId, seen)
      }
      if (seen.count >= limit) return false
      seen.count++
      return true
    },
  }
}
`
