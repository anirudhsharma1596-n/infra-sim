/** A thread for every task, which has no limit at all. */
export const starter = `// A thread does one task at a time. There are workers threads,
// and at most maxWaiting tasks may wait for one.
// submit(task): a task has arrived. Give 'run', 'wait' or 'reject'.
// finish(task): a task is done. Give the waiting task to start now, or null.
function createPool(workers, maxWaiting) {
  return {
    submit(task) {
      // A new thread for every task. Simple, until many arrive at once.
      return 'run'
    },
    finish(task) {
      return null
    },
  }
}
`
