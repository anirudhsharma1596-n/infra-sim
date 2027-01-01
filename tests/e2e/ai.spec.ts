import { expect, test, type Page } from '@playwright/test'
import { exampleProject } from '../../src/scenarios/blank/example.ts'

const nodes = (page: Page) => page.locator('.react-flow__node')
const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`)
const details = (page: Page) => page.getByRole('complementary')
const settings = (page: Page) => details(page).getByRole('region', { name: 'Settings' })
const requests = (page: Page) => page.getByRole('region', { name: 'Requests' })
const results = (page: Page) => page.getByTestId('load-results')
const tab = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
const open = (page: Page, name: string) => page.getByRole('link', { name }).click()

async function openExample(page: Page) {
  await open(page, 'Blank canvas')
  await tab(page, 'Requests')
  await requests(page).getByRole('button', { name: 'Load example' }).click()
  await expect(nodes(page)).toHaveCount(8)
  // The whole example is brought into view.
  for (const id of ['users', 'embed', 'db']) await expect(node(page, id)).toBeInViewport()
}

async function runLoad(page: Page) {
  await page.getByRole('button', { name: '▶ Run load test' }).click()
  await expect(page.getByText('Running…')).toHaveCount(0)
  await expect(results(page)).toBeVisible()
}

async function set(page: Page, id: string, label: string, value: string) {
  await node(page, id).click()
  const field = settings(page).getByLabel(label)
  await field.fill(value)
  await field.press('Enter')
}

/** A time as the table shows it, in milliseconds. */
async function p50(page: Page) {
  const text = await page.getByTestId('load-ask').locator('td').first().innerText()
  const value = Number.parseFloat(text.replaceAll(',', ''))
  return text.endsWith('ms') ? value : value * 1000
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

test('the example agent answers, and the path shows every call', async ({ page }) => {
  await openExample(page)
  await page.getByRole('button', { name: '▶ Run requests' }).click()

  await expect(page.getByText('2 of 2 passed')).toBeVisible()
  const first = page.getByTestId('test-ask')
  await expect(first).toContainText('This is the model’s sample answer.')
  for (const id of ['gateway', 'agent', 'embed', 'vectors', 'ai', 'tool', 'db']) {
    await expect(first).toContainText(id)
  }
})

test('more tool calls make the agent slower and dearer', async ({ page }) => {
  await openExample(page)
  await tab(page, 'Load')
  await runLoad(page)
  await expect(page.getByTestId('load-ask')).toContainText('✓ Meets')
  const before = await p50(page)
  await page.getByRole('button', { name: 'Keep to compare' }).click()

  await set(page, 'ai', 'Tools it asks for before answering', '3')
  await runLoad(page)

  expect(await p50(page)).toBeGreaterThan(before + 1000)
  const cost = page.getByTestId('comparison').getByRole('row', { name: /^Cost a month/ })
  const [kept, latest] = await cost.locator('td').allInnerTexts()
  const dollars = (text: string) => Number(text.replace(/[^0-9.]/g, ''))
  expect(dollars(latest!)).toBeGreaterThan(dollars(kept!))
})

test('more traffic finds the first thing to run out', async ({ page }) => {
  await openExample(page)
  await tab(page, 'Load')
  await page.getByLabel('Requests per second (peak)').fill('300')
  await runLoad(page)

  await expect(results(page)).toContainText('Embedding model is overloaded')
  await expect(page.getByTestId('load-ask')).toContainText('✗ Misses')
})

test('an agent with little room says how many can run at once', async ({ page }) => {
  await openExample(page)
  await set(page, 'agent', 'Most running at once', '20')
  await tab(page, 'Load')
  await runLoad(page)

  await expect(results(page)).toContainText('Agent is out of room: 20 can run at once')
})

test('warns when the vector index no longer fits in memory', async ({ page }) => {
  await openExample(page)
  await node(page, 'vectors').click()
  await expect(settings(page)).not.toContainText('▲')

  await set(page, 'vectors', 'Stored vectors', '1000000')
  await expect(settings(page)).toContainText('doesn’t fit in memory')

  await node(page, 'embed').click()
  await settings(page).getByLabel('Numbers in each vector').selectOption('256')
  await node(page, 'vectors').click()
  await expect(settings(page)).not.toContainText('▲')
})

test('requests you write are sent, checked and kept', async ({ page }) => {
  await open(page, 'Blank canvas')
  await page.getByRole('button', { name: 'Add API gateway' }).click()
  await node(page, 'users').click()
  await details(page).getByLabel('Connect to').selectOption('gateway')
  await details(page).getByRole('button', { name: 'Connect', exact: true }).click()
  await tab(page, 'Requests')

  await page.getByRole('button', { name: '▶ Run requests' }).click()
  await expect(page.getByText('2 of 2 passed')).toBeVisible()
  await expect(page.getByTestId('test-ask')).toContainText('Not written yet')

  const first = requests(page).getByRole('listitem').first()
  await first.getByLabel('Name').fill('order status')
  await expect(first).toContainText('starting with a letter')
  await first.getByLabel('Name').fill('order-status')
  await first.getByLabel('Status expected').fill('201')
  await requests(page).getByRole('button', { name: 'Add request' }).click()
  await expect(requests(page).getByRole('listitem')).toHaveCount(2)
  await requests(page).getByLabel(/^Records/).fill('{ oops')
  await expect(requests(page)).toContainText('aren’t valid JSON')

  await page.getByRole('button', { name: '▶ Run requests' }).click()
  await expect(page.getByTestId('test-order-status')).toContainText('Expected status 201, got 200.')
  await expect(page.getByText('2 of 4 passed')).toBeVisible()

  // The two canvases are saved apart.
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await open(page, 'Streaming service')
  await expect(nodes(page)).toHaveCount(1)
  await page.reload()
  await open(page, 'Blank canvas')
  await expect(nodes(page)).toHaveCount(2)
  await tab(page, 'Requests')
  await expect(requests(page).getByRole('listitem').first().getByLabel('Name')).toHaveValue(
    'order-status',
  )
})

test('undo brings your own canvas back after loading the example', async ({ page }) => {
  await open(page, 'Blank canvas')
  await page.getByRole('button', { name: 'Add Agent' }).click()
  await tab(page, 'Requests')
  await requests(page).getByRole('listitem').first().getByLabel('Path').fill('/mine')
  await requests(page).getByRole('button', { name: 'Load example' }).click()
  await expect(nodes(page)).toHaveCount(8)

  await page.getByRole('button', { name: 'Undo' }).click()

  await expect(nodes(page)).toHaveCount(2)
  await expect(requests(page).getByRole('listitem').first().getByLabel('Path')).toHaveValue('/mine')
})

test('every number on an AI box shows a source or says it is an estimate', async ({ page }) => {
  await openExample(page)

  for (const id of ['ai', 'embed', 'vectors', 'agent', 'tool']) {
    await node(page, id).click()
    await details(page).getByText('Numbers used, and sources').click()
    const numbers = details(page).locator('dd')
    await expect(numbers.first()).toBeVisible()
    for (const text of await numbers.allInnerTexts()) {
      expect(text).toMatch(/estimate|AWS|OpenSearch|pgvector/)
    }
    // Closed again, so the next box's list opens rather than shuts.
    await details(page).getByText('Numbers used, and sources').click()
  }
})

test('a blank canvas from a file opens there, and its code asks before running', async ({ page }) => {
  await page.getByLabel('Project file to import').setInputFiles({
    name: 'agent.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(exampleProject())),
  })
  await expect(page).toHaveURL(/#\/blank$/)
  await expect(nodes(page)).toHaveCount(8)

  await page.getByRole('button', { name: '▶ Run requests' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Run it' }).click()

  await expect(page.getByText('2 of 2 passed')).toBeVisible()
  await open(page, 'Streaming service')
  await expect(nodes(page)).toHaveCount(1)
})

test('a box added from a lab goes to the canvas used last, and shows it', async ({ page }) => {
  await open(page, 'Blank canvas')
  await open(page, 'Consistent hashing')

  await page.getByRole('button', { name: 'Add Agent' }).click()

  await expect(page).toHaveURL(/#\/blank$/)
  await expect(node(page, 'agent')).toBeVisible()
})

