import { expect, test, type Page } from '@playwright/test'
import { asFile, twoServerProject } from './twoServers.ts'
import { openTraffic } from './open.ts'

const nodes = (page: Page) => page.locator('.react-flow__node')
const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`)
const tab = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
const results = (page: Page) => page.getByTestId('load-results')
const rate = (page: Page) => page.getByLabel('Requests per second (peak)')

async function runLoad(page: Page) {
  await page.getByRole('button', { name: 'Run load test' }).click()
}

/** The two-server solution, imported and approved, with the load tab open. */
async function openSolution(page: Page) {
  await page.getByLabel('Project file to import').setInputFiles(asFile(twoServerProject()))
  await page.getByRole('button', { name: 'Dismiss message' }).click()
  await tab(page, 'Load')
  await runLoad(page)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Run it' }).click()
  await expect(results(page)).toBeVisible()
  await openTraffic(page)
}

let problems: string[]

test.beforeEach(async ({ page }) => {
  problems = []
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) problems.push(message.text())
  })
  await page.goto('/#/streaming')
  await expect(nodes(page)).toHaveCount(1)
})

test.afterEach(() => expect(problems).toEqual([]))

test('the reference solution meets every target, shown on charts and canvas', async ({ page }) => {
  await openSolution(page)

  await expect(page.getByText('✓ Meets every target')).toBeVisible()
  await expect(results(page)).toContainText('No bottleneck')
  await expect(results(page)).toContainText('cache, catalog: 100% of lookups hit')
  // A flat line has no height, so look at what was drawn rather than for visibility.
  await expect(page.locator('.recharts-line-curve').first()).toHaveAttribute('d', /^M[\d.]+,[\d.]+L/)
  await expect(node(page, 'app')).toContainText('✓ 63% busy')
  // The load panel is tall, so the whole design is brought back into view.
  for (const id of ['users', 'lb', 'app', 'cache', 'db', 'ai', 'storage', 'vpc']) {
    await expect(node(page, id)).toBeInViewport({ ratio: 0.99 })
  }
  // Nothing is playing, so no line moves.
  const moving = page.locator('.react-flow__edge.animated')
  await expect(moving).toHaveCount(0)

  await node(page, 'db').click()
  await expect(page.getByRole('complementary')).toContainText('50% busy')
  await expect(page.getByRole('complementary')).toContainText('Size in the model: 1,000 reads/s')

  await page.getByRole('button', { name: 'Show the numbers' }).click()
  await expect(page.getByRole('row')).toContainText(['Second'])

  const slider = page.getByRole('slider')
  await slider.fill('10')
  await expect(page.getByText('Canvas shows second 10')).toBeVisible()
  await page.getByRole('button', { name: 'Play' }).click()
  await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(12)
  await expect(moving).toHaveCount(8)
  await page.getByRole('button', { name: 'Pause' }).click()
  await expect(moving).toHaveCount(0)
})

test('more traffic overloads the app server, and two runs can be compared', async ({ page }) => {
  await openSolution(page)
  await page.getByRole('button', { name: 'Keep to compare' }).click()

  await rate(page).fill('10000')
  // Old results no longer colour the canvas.
  await expect(page.getByText('Something has changed since')).toBeVisible()
  await expect(node(page, 'app')).not.toContainText('busy')

  await runLoad(page)
  await expect(results(page)).toContainText('App server is overloaded')
  await expect(page.getByText('✗ Misses the targets for Catalog and Recommendations')).toBeVisible()
  await expect(node(page, 'app')).toContainText('overloaded')

  const comparison = page.getByTestId('comparison')
  await expect(comparison.getByRole('row', { name: /Peak requests/ })).toContainText('5,000')
  await expect(comparison.getByRole('row', { name: /Peak requests/ })).toContainText('10,000')
})

test('code that stops caching moves the load to the database', async ({ page }) => {
  await openSolution(page)

  await tab(page, 'Code')
  await node(page, 'app').click()
  const editor = page.getByRole('textbox', { name: 'Code for app' })
  await editor.fill(
    "async function handle(req, send) {\n  return await send('db', { op: 'get', key: 'catalog' })\n}",
  )
  await tab(page, 'Load')
  await runLoad(page)

  await expect(results(page)).toContainText('Database is overloaded')
  // The CDN still caches videos, but the catalog is no longer cached.
  await expect(results(page)).toContainText('cdn memory')
  await expect(results(page)).not.toContainText('cache, catalog')
  await expect(node(page, 'db')).toContainText('overloaded')
})

test('an endless loop stops the load test', async ({ page }) => {
  await tab(page, 'Load')
  await page.getByRole('button', { name: 'Add API gateway' }).click()
  await node(page, 'users').click()
  await page.getByLabel('Connect to').selectOption('gateway')
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await tab(page, 'Code')
  await node(page, 'gateway').click()
  await page
    .getByRole('textbox', { name: 'Code for gateway' })
    .fill('async function handle() {\n  while (true) {}\n}')
  await tab(page, 'Load')
  await runLoad(page)

  await expect(page.getByRole('alert')).toContainText("gateway didn't finish within 3 seconds")
})

test('traffic settings are saved', async ({ page }) => {
  await tab(page, 'Load')
  await rate(page).fill('1234')
  await page.getByLabel('Pattern').selectOption('spike')
  await page.getByLabel('Video %').fill('50')
  await expect(page.getByText('The shares are scaled to add up to 100%')).toBeVisible()
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()

  await page.reload()
  await tab(page, 'Load')

  await expect(rate(page)).toHaveValue('1234')
  await expect(page.getByLabel('Pattern')).toHaveValue('spike')
  await expect(page.getByLabel('Video %')).toHaveValue('50')
})
