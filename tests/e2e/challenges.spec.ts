import { expect, test, type Page } from '@playwright/test'

const nodes = (page: Page) => page.locator('.react-flow__node')
const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`)
const details = (page: Page) => page.getByRole('complementary')
const settings = (page: Page) => details(page).getByRole('region', { name: 'Settings' })
const results = (page: Page) => page.getByTestId('load-results')
const tab = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
const open = (page: Page, name: string) => page.getByRole('link', { name, exact: true }).click()
const add = (page: Page, name: string) => page.getByRole('button', { name: `Add ${name}` }).click()

async function runLoad(page: Page) {
  await page.getByRole('button', { name: '▶ Run load test' }).click()
  await expect(page.getByText('Running…')).toHaveCount(0)
}

/** A worked answer, imported and approved, with its tests run. */
async function openAnswer(page: Page, file: string, boxes: number) {
  await page.getByLabel('Project file to import').setInputFiles(`examples/${file}`)
  await expect(nodes(page)).toHaveCount(boxes)
  await page.getByRole('button', { name: 'Dismiss message' }).click()
  await page.getByRole('button', { name: '▶ Run tests' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Run it' }).click()
}

async function connect(page: Page, from: string, to: string) {
  await node(page, from).click()
  await page.getByLabel('Connect to').selectOption(to)
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
}

async function set(page: Page, id: string, label: string, value: string) {
  await node(page, id).click()
  const field = settings(page).getByLabel(label)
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
  await page.goto('/')
  await expect(nodes(page)).toHaveCount(1)
})

test.afterEach(() => expect(problems).toEqual([]))

test('the URL shortener’s answer passes its tests and meets its targets', async ({ page }) => {
  await open(page, 'URL shortener')
  await expect(details(page)).toContainText('Build a link shortener')

  await openAnswer(page, 'url-shortener-solution.json', 6)
  await expect(page.getByText('5 of 5 passed')).toBeVisible()

  await tab(page, 'Load')
  await runLoad(page)
  await expect(page.getByText('✓ Meets every target')).toBeVisible()
})

test('orders are charged after the answer, and pile up when too few are handled', async ({
  page,
}) => {
  await open(page, 'Online shop')
  // Wait for the shop's canvas: a file chosen while the screens change is lost.
  await expect(details(page)).toContainText('Build an online shop')

  await openAnswer(page, 'shop-solution.json', 9)
  await expect(page.getByText('8 of 8 passed')).toBeVisible()

  await tab(page, 'Load')
  await runLoad(page)
  await expect(page.getByText('✓ Meets every target')).toBeVisible()
  await expect(page.getByTestId('queues')).toContainText('All were handled')

  await set(page, 'queue', 'Messages handled at once', '20')
  await runLoad(page)

  // Users are no slower; it is the work behind the queue that falls behind.
  await expect(
    page.getByText('Every request meets its target, but work is piling up in queue'),
  ).toBeVisible()
  await expect(page.getByTestId('queues')).toContainText('were left at the end')
  await expect(results(page)).toContainText('Messages pile up in Queue')
  await expect(page.getByTestId('events')).toContainText('Messages are piling up in Queue')
  await expect(node(page, 'queue')).toContainText('waiting')
})

test('a server behind a queue starts with code for messages', async ({ page }) => {
  await open(page, 'Online shop')
  await add(page, 'Queue')
  await add(page, 'App server')
  await connect(page, 'queue', 'app')

  await tab(page, 'Code')
  await node(page, 'app').click()

  await expect(page.getByRole('textbox', { name: 'Code for app' })).toContainText(
    'Messages from the queue arrive here',
  )
})

test('each challenge keeps its own design', async ({ page }) => {
  await open(page, 'URL shortener')
  await add(page, 'Cache')
  await expect(nodes(page)).toHaveCount(2)
  await open(page, 'Online shop')
  await expect(nodes(page)).toHaveCount(1)
  await add(page, 'Queue')
  await add(page, 'Payment provider')
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()

  await page.reload()

  await expect(nodes(page)).toHaveCount(3)
  await open(page, 'URL shortener')
  await expect(node(page, 'cache')).toBeVisible()
  await open(page, 'Streaming service')
  await expect(nodes(page)).toHaveCount(1)
})

test('a Cache can evict with the code from the lab', async ({ page }) => {
  await openAnswer(page, 'streaming-solution.json', 10)
  await node(page, 'cache').click()
  await settings(page).getByLabel('Eviction').selectOption('own')
  await expect(details(page).getByRole('button', { name: 'Edit its code' })).toBeVisible()

  await tab(page, 'Load')
  await runLoad(page)

  await expect(results(page)).toContainText('with your eviction code (approximate)')
})
