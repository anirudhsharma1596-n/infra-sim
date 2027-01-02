// The thread pool lab in Python.
export const pythonStarter = `# A thread does one task at a time. There are workers threads,
# and at most max_waiting tasks may wait for one.
# submit(task): a task has arrived. Give 'run', 'wait' or 'reject'.
# finish(task): a task is done. Give the waiting task to start now, or None.
class Pool:
    def __init__(self, workers, max_waiting):
        self.workers = workers
        self.max_waiting = max_waiting

    def submit(self, task):
        # A new thread for every task. Simple, until many arrive at once.
        return 'run'

    def finish(self, task):
        return None


def create_pool(workers, max_waiting):
    return Pool(workers, max_waiting)
`

export const pythonSolution = `class Pool:
    def __init__(self, workers, max_waiting):
        self.workers = workers
        self.max_waiting = max_waiting
        self.busy = 0
        self.line = []

    def submit(self, task):
        if self.busy < self.workers:
            self.busy += 1
            return 'run'
        if len(self.line) >= self.max_waiting:
            return 'reject'
        self.line.append(task)
        return 'wait'

    def finish(self, task):
        # The thread stays busy if something is waiting for it.
        if self.line:
            return self.line.pop(0)
        self.busy -= 1
        return None


def create_pool(workers, max_waiting):
    return Pool(workers, max_waiting)
`
