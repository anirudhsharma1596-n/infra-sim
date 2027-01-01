import { expect, test, type Page } from '@playwright/test'
import { asFile, twoServerProject } from './twoServers.ts'
import { openTraffic } from './open.ts'

// Settings, failures and cost. The first three tests are the acceptance checks
// for this milestone.
const nodes = (page: Page) => page.locator('.react-flow__node')
const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`)
const tab = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
const results = (page: Page) => page.getByTestId('load-results')
const details = (page: Page) => page.getByRole('complementary')
const settings = (page: Page) => details(page).getByRole('region', { name: 'Settings' })

async function runLoad(page: Page) {
  await page.getByRole('button', { name: 'Run load test' }).click()
  await expect(page.getByText('Running…')).toHaveCount(0)
}

/** The two-server solution, imported and approved, with the load tab open. */
async function openSolution(page: Page) {
  await page.getByLabel('Project file to import').setInputFiles(asFile(twoServerProject()))
  await page.getByRole('button', { name: 'Dismiss message' }).click()
  await tab(page, 'Load')
  await page.getByRole('button', { name: 'Run load test' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Run it' }).click()
  await expect(results(page)).toBeVisible()
  await openTraffic(page)
}

async function setNumber(page: Page, label: string, value: string) {
  const field = settings(page).getByLabel(label, { exact: true })
  await field.fill(value)
  await field.press('Enter')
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

/** What reaches the database at the second the canvas shows. */
async function databaseLoad(page: Page) {
  await node(page, 'db').click()
  const text = await details(page)
    .getByText(/requests\/s arriving/)
    .innerText()
  return Number(/([\d,]+) requests\/s arriving/.exec(text)![1]!.replaceAll(',', ''))
}

test('adding a cache lowers database load', async ({ page }) => {
  await openSolution(page)
  // Take the Cache away, and the lines of code that use it.
  await node(page, 'cache').click()
  await details(page).getByRole('button', { name: 'Delete component' }).click()
  await tab(page, 'Code')
  await node(page, 'app').click()
  await page.getByRole('textbox', { name: 'Code for app' }).fill(`async function handle(req, send) {
  const stored = await send('db', { op: 'get', key: 'catalog' })
  return stored
}`)
  await tab(page, 'Load')
  await runLoad(page)
  const without = await databaseLoad(page)

  await page.getByRole('button', { name: 'Add Cache' }).click()
  await node(page, 'app').click()
  await details(page).getByLabel('Connect to').selectOption('cache')
  await details(page).getByRole('button', { name: 'Connect', exact: true }).click()
  await tab(page, 'Code')
  await node(page, 'app').click()
  await page.getByRole('textbox', { name: 'Code for app' }).fill(`async function handle(req, send) {
  const cached = await send('cache', { op: 'get', key: 'catalog' })
  if (cached.status === 200) return cached
  const stored = await send('db', { op: 'get', key: 'catalog' })
  await send('cache', { op: 'set', key: 'catalog', value: stored.body, ttlSeconds: 60 })
  return stored
}`)
  await tab(page, 'Load')
  await runLoad(page)

  expect(without).toBeGreaterThan(900)
  expect(await databaseLoad(page)).toBeLessThan(without / 10)
})

test('killing the only server causes errors', async ({ page }) => {
  await openSolution(page)
  await page.getByLabel('Requests per second (peak)').fill('2000')
  await node(page, 'app').click()
  await setNumber(page, 'Instances', '1')
  await runLoad(page)
  await expect(page.getByTestId('load-catalog')).toContainText('0%✓ Meets')

  await page.getByRole('button', { name: '+ Add a failure' }).click()
  await runLoad(page)

  await expect(page.getByTestId('events')).toContainText('A server in App server stopped.')
  await expect(page.getByTestId('load-catalog')).toContainText('✗ Misses')
  await expect(page.getByTestId('load-catalog')).not.toContainText('0%✓')
  // The canvas shows a second while it is down.
  await expect(node(page, 'app')).toContainText('✗ down')
})

test('says why the load balancer did not react to a short failure', async ({ page }) => {
  await openSolution(page)

  await page.getByRole('button', { name: '+ Add a failure' }).click()
  await runLoad(page)

  await expect(page.getByTestId('events')).toContainText(
    "The load balancer didn't notice: it takes 60 s of failed health checks",
  )
})

test('every number shows a source or says it is an estimate', async ({ page }) => {
  await openSolution(page)

  for (const id of ['gateway', 'cdn', 'lb', 'app', 'cache', 'db', 'storage', 'ai', 'vpc']) {
    await node(page, id).click()
    await details(page).getByText('Numbers used, and sources').click()
    const numbers = details(page).locator('dd')
    await expect(numbers.first()).toBeVisible()
    for (const text of await numbers.allInnerTexts()) expect(text).toMatch(/estimate|AWS/)
  }

  await page.getByText('Each charge and its price').click()
  await page.getByText('Each promise used').click()
  for (const name of ['Monthly cost', 'Availability']) {
    const items = page.getByRole('region', { name }).getByRole('listitem')
    await expect(items.first()).toBeVisible()
    for (const text of await items.allInnerTexts()) expect(text).toMatch(/estimate|AWS/)
  }
  await expect(page.getByRole('link', { name: 'AWS' }).first()).toHaveAttribute('href', /^https:/)
})

test('the page itself does not scroll, however long the results are', async ({ page }) => {
  await openSolution(page)

  const extra = await page.evaluate(
    () => document.documentElement.scrollHeight - window.innerHeight,
  )
  expect(extra).toBeLessThanOrEqual(0)
})

test('cost and availability follow the settings', async ({ page }) => {
  await openSolution(page)
  const row = page.getByTestId('cost-app')
  await expect(row).toContainText('$61')
  await expect(page.getByTestId('availability')).toContainText('99.93%')
  await page.getByRole('button', { name: 'Keep to compare' }).click()

  await node(page, 'app').click()
  await setNumber(page, 'Instances', '4')
  await settings(page).getByLabel('Availability zones').selectOption('1')
  await expect(node(page, 'app')).toContainText('×4 · private')
  await expect(page.getByText('Something has changed since')).toBeVisible()
  await runLoad(page)

  await expect(row).toContainText('$122')
  // One zone gets AWS's lower promise.
  const comparison = page.getByTestId('comparison')
  await expect(comparison.getByRole('row', { name: /Catalog availability/ })).toContainText(
    'Catalog availability99.93%99.44%',
  )
})

// The AI model is outside the virtual network, so calls to it pay for the NAT gateway.
test('data through the NAT gateway is charged for', async ({ page }) => {
  await openSolution(page)

  await page.getByText('Each charge and its price').click()
  await expect(page.getByText(/Data through NAT: \$[1-9]/)).toBeVisible()
})

test('a setting is one undo step, and is saved', async ({ page }) => {
  await page.getByRole('button', { name: 'Add App server' }).click()
  await node(page, 'app').click()
  await setNumber(page, 'Instances', '7')
  await expect(node(page, 'app')).toContainText('×7')

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(node(page, 'app')).toContainText('×2')
  await page.getByRole('button', { name: 'Redo' }).click()
  await expect(node(page, 'app')).toContainText('×7')
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()

  await page.reload()
  await node(page, 'app').click()
  await expect(settings(page).getByLabel('Instances', { exact: true })).toHaveValue('7')
})

test('a private server with no way out says so in the tests', async ({ page }) => {
  await openSolution(page)
  await node(page, 'vpc').click()
  await settings(page).getByLabel('NAT gateways').selectOption('none')
  await tab(page, 'Tests')
  await page.getByRole('button', { name: /Run tests/ }).click()

  await expect(page.getByText(/app can't reach ai from its private subnet/).first()).toBeVisible()
})
