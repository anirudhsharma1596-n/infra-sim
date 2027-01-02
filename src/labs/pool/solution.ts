/** A fixed number of threads, and a line with a limit. */
export const solution = `function createPool(workers, maxWaiting) {
  let busy = 0
  const line = []
  return {
    submit(task) {
      if (busy < workers) {
        busy++
        return 'run'
      }
      if (line.length >= maxWaiting) return 'reject'
      line.push(task)
      return 'wait'
    },
    finish(task) {
      // The thread stays busy if something is waiting for it.
      if (line.length > 0) return line.shift()
      busy--
      return null
    },
  }
}
`
