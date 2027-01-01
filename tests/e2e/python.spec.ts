import { expect, test, type Page } from '@playwright/test'
import { pythonSolution as cache } from '../../src/labs/cache/python.ts'
import { pythonSolution as hashing } from '../../src/labs/hashing/python.ts'

const nodes = (page: Page) => page.locator('.react-flow__node')
const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`)
const details = (page: Page) => page.getByRole('complementary')
const language = (page: Page) => page.getByRole('combobox', { name: 'Language' })
const editor = (page: Page, name: string) => page.getByRole('textbox', { name: `Code for ${name}` })
const open = (page: Page, name: string) => page.getByRole('link', { name, exact: true }).click()
const tab = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
const labResults = (page: Page) => page.getByTestId('lab-results')
const runLab = (page: Page) => page.getByRole('button', { name: '▶ Run', exact: true }).click()

let problems: string[]

test.beforeEach(async ({ page }) => {
  problems = []
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) problems.push(message.text())
  })
  await page.goto('/')
  await expect(nodes(page)).toHaveCount(1)
})

test.afterEach(() => expect(problems).toEqual([]))

test('each language keeps its own code, and the choice is kept', async ({ page }) => {
  await page.getByRole('button', { name: 'Add API gateway' }).click()
  await tab(page, 'Code')
  await expect(editor(page, 'gateway')).toContainText('async function handle')

  await language(page).selectOption('python')
  await expect(editor(page, 'gateway')).toContainText('async def handle')
  await editor(page, 'gateway').fill('# mine, in Python')

  await language(page).selectOption('javascript')
  await expect(editor(page, 'gateway')).toContainText('async function handle')
  await editor(page, 'gateway').fill('// mine, in JavaScript')

  await language(page).selectOption('python')
  await expect(editor(page, 'gateway')).toHaveText('# mine, in Python')
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()

  await page.reload()
  await tab(page, 'Code')
  await node(page, 'gateway').click()
  await expect(language(page)).toHaveValue('python')
  await expect(editor(page, 'gateway')).toHaveText('# mine, in Python')
})

for (const [canvas, file, boxes, passed] of [
  ['Streaming service', 'streaming-solution.json', 10, '7 of 7 passed'],
  ['Online shop', 'shop-solution.json', 9, null],
] as const) {
  test(`the ${canvas.toLowerCase()} answer passes its tests in Python`, async ({ page }) => {
    await open(page, canvas)
    // Wait for its canvas: a file chosen while the screens change is lost.
    await expect(page.getByRole('link', { name: canvas, exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    )
    await page.getByLabel('Project file to import').setInputFiles(`examples/${file}`)
    await expect(nodes(page)).toHaveCount(boxes)
    await page.getByRole('button', { name: 'Dismiss message' }).click()
    await tab(page, 'Code')
    await language(page).selectOption('python')

    // Code from a file still needs a yes.
    await page.getByRole('button', { name: '▶ Run tests' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Run it' }).click()

    await expect(page.getByText(passed ?? /(\d+) of \1 passed/)).toBeVisible()
  })
}

test('a Python load test runs, and the hints are written for Python', async ({ page }) => {
  await page.getByLabel('Project file to import').setInputFiles('examples/streaming-solution.json')
  await expect(nodes(page)).toHaveCount(10)
  await page.getByRole('button', { name: 'Dismiss message' }).click()
  await tab(page, 'Code')
  await language(page).selectOption('python')

  await node(page, 'db').click()
  await expect(details(page)).toContainText("send('db', {'op': 'get', 'key': key})")

  await tab(page, 'Load')
  await page.getByRole('button', { name: '▶ Run load test' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Run it' }).click()
  await expect(page.getByText('Running…')).toHaveCount(0, { timeout: 30_000 })
  await expect(page.getByTestId('load-results')).toContainText('p99')
})

test('a lab runs Python, and says which line went wrong', async ({ page }) => {
  await open(page, 'Consistent hashing')
  await language(page).selectOption('python')
  await expect(editor(page, 'shard_for')).toContainText('def shard_for')
  await runLab(page)
  await expect(labResults(page)).toContainText('3 of 5 tests pass')

  await editor(page, 'shard_for').fill('def shard_for(key, servers):\n    return missing')
  await runLab(page)
  await expect(labResults(page)).toContainText("Line 2: NameError: name 'missing' isn't defined")

  await editor(page, 'shard_for').fill(hashing)
  await runLab(page)
  await expect(labResults(page)).toContainText('5 of 5 tests pass')

  // The JavaScript is still there.
  await language(page).selectOption('javascript')
  await expect(editor(page, 'shardFor')).toContainText('function shardFor')
})

test('an endless Python loop is stopped and the lab stays usable', async ({ page }) => {
  await open(page, 'Consistent hashing')
  await language(page).selectOption('python')
  await editor(page, 'shard_for').fill('def shard_for(key, servers):\n    while True:\n        pass')
  await runLab(page)

  // Python is given 10 seconds.
  await expect(labResults(page)).toContainText('ran too long', { timeout: 20_000 })
  await editor(page, 'shard_for').fill(hashing)
  await runLab(page)
  await expect(labResults(page)).toContainText('5 of 5 tests pass')
})

test('a Cache box tries your Python eviction code', async ({ page }) => {
  await open(page, 'Cache eviction')
  await language(page).selectOption('python')
  await editor(page, 'create_cache').fill(cache)
  await runLab(page)
  await expect(labResults(page)).not.toContainText('Running…', { timeout: 20_000 })
  await expect(labResults(page)).toContainText(/(\d+) of \1 tests pass/)

  await open(page, 'Streaming service')
  await page.getByLabel('Project file to import').setInputFiles('examples/streaming-solution.json')
  await expect(nodes(page)).toHaveCount(10)
  await page.getByRole('button', { name: 'Dismiss message' }).click()
  await tab(page, 'Code')
  await language(page).selectOption('python')
  await node(page, 'cache').click()
  await details(page).getByLabel('Eviction').selectOption('own')
  await tab(page, 'Code')
  await node(page, 'cache').click()
  await expect(editor(page, 'cache')).toContainText('def create_cache')

  await tab(page, 'Load')
  await page.getByRole('button', { name: '▶ Run load test' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Run it' }).click()
  await expect(page.getByText('Running…')).toHaveCount(0, { timeout: 30_000 })
  const results = page.getByTestId('load-results')
  await expect(results).toContainText('with your eviction code (approximate)')
  // A mistake in it would be listed with the line it is on.
  await expect(results).not.toContainText('line ')
})
