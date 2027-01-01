import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

const nodes = (page: Page) => page.locator('.react-flow__node')
const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`)
const details = (page: Page) => page.getByRole('complementary')
const settings = (page: Page) => details(page).getByRole('region', { name: 'Settings' })
const events = (page: Page) => page.getByTestId('events')
const tab = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()

/** The reference solution with another database in DynamoDB's place. */
async function openSolution(
  page: Page,
  type: string,
  { aws = {}, appCode }: { aws?: Record<string, unknown>; appCode?: string } = {},
) {
  const project = JSON.parse(readFileSync('examples/streaming-solution.json', 'utf8'))
  const byId = (id: string) => project.nodes.find((item: { id: string }) => item.id === id)
  const db = byId('db')
  db.type = type
  db.params.aws = aws
  if (appCode) byId('app').code = appCode
  await page.getByLabel('Project file to import').setInputFiles({
    name: 'design.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(project)),
  })
  await page.getByRole('button', { name: 'Dismiss message' }).click()
}

const approve = (page: Page) =>
  page.getByRole('alertdialog').getByRole('button', { name: 'Run it' }).click()

async function runLoad(page: Page) {
  await page.getByRole('button', { name: '▶ Run load test' }).click()
  await expect(page.getByText('Running…')).toHaveCount(0)
}

async function openLoad(page: Page) {
  await tab(page, 'Load')
  await page.getByRole('button', { name: '▶ Run load test' }).click()
  await approve(page)
  await expect(page.getByTestId('load-results')).toBeVisible()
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

test('a new database from the menu takes the id code already uses', async ({ page }) => {
  await page.getByRole('button', { name: 'Add PostgreSQL' }).click()
  await expect(node(page, 'db')).toContainText('PostgreSQL')
  await expect(node(page, 'db')).toContainText('RDS')

  await page.getByRole('button', { name: 'Add Cassandra' }).click()
  await expect(node(page, 'db2')).toContainText('3 nodes')
})

for (const [type, name] of [
  ['postgres', 'PostgreSQL'],
  ['mongodb', 'MongoDB'],
  ['cassandra', 'Cassandra'],
]) {
  test(`the streaming tests pass on ${name}`, async ({ page }) => {
    await openSolution(page, type!)
    await page.getByRole('button', { name: /Run tests/ }).click()
    await approve(page)

    await expect(page.getByText('7 of 7 passed')).toBeVisible()
    await expect(node(page, 'db')).toContainText(name!)
  })
}

/** Answers with whatever the database says, so its failures reach the user. */
const READ_THROUGH = `async function handle(req, send) {
  return await send('db', { op: 'get', key: 'catalog' })
}`

test('a stopped Cassandra node breaks reads at ALL, not at QUORUM', async ({ page }) => {
  await openSolution(page, 'cassandra', { appCode: READ_THROUGH })
  await openLoad(page)
  // Few enough requests for two nodes to carry, so that only consistency matters.
  await page.getByLabel('Requests per second (peak)').fill('1000')
  await page.getByRole('button', { name: '+ Add a failure' }).click()
  await page.getByTestId('failure').getByLabel('What').selectOption('db')
  await runLoad(page)

  await expect(events(page)).toContainText('A node of Cassandra stopped.')
  await expect(events(page)).not.toContainText('can’t answer')
  await expect(page.getByTestId('load-catalog')).toContainText('0%✓ Meets')

  await node(page, 'db').click()
  await settings(page).getByLabel('Read consistency').selectOption('all')
  await runLoad(page)

  await expect(events(page)).toContainText('Cassandra can’t answer 100% of reads')
  await expect(page.getByTestId('load-catalog')).toContainText('✗ Misses')
})

test('PostgreSQL turns away app servers beyond its connections', async ({ page }) => {
  await openSolution(page, 'postgres', { aws: { connections: 500 } })
  await openLoad(page)

  await expect(events(page)).toContainText(
    'App servers want 1,000 connections to PostgreSQL, which allows 450.',
  )
  await expect(page.getByTestId('load-results')).toContainText('runs out of connections')
})

test('risky settings are warned about', async ({ page }) => {
  await page.getByRole('button', { name: 'Add MongoDB' }).click()
  await node(page, 'db').click()
  await expect(settings(page)).not.toContainText('▲')

  await settings(page).getByLabel('Write concern').selectOption('1')
  await expect(settings(page)).toContainText('a write can be lost')
})

test('every number shows a source or says it is an estimate', async ({ page }) => {
  for (const name of ['PostgreSQL', 'MongoDB', 'Cassandra']) {
    await page.getByRole('button', { name: `Add ${name}` }).click()
  }

  for (const id of ['db', 'db2', 'db3']) {
    await node(page, id).click()
    await details(page).getByText('Numbers used, and sources').click()
    const numbers = details(page).locator('dd')
    await expect(numbers.first()).toBeVisible()
    for (const text of await numbers.allInnerTexts()) {
      expect(text).toMatch(/estimate|AWS|MongoDB|Apache Cassandra/)
    }
  }
})

test('says when a failure is too short for the standby to take over', async ({ page }) => {
  await openSolution(page, 'postgres', { aws: { standby: true } })
  await openLoad(page)
  await page.getByRole('button', { name: '+ Add a failure' }).click()
  await page.getByTestId('failure').getByLabel('What').selectOption('db')

  await expect(page.getByTestId('failure')).toContainText('The standby needs about 90 s')
})
