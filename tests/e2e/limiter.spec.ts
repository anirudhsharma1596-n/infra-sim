import { expect, test, type Page } from '@playwright/test'

const nodes = (page: Page) => page.locator('.react-flow__node')
const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`)
const menu = (page: Page) => page.getByRole('navigation', { name: 'Components' })
const panel = (page: Page) => page.getByRole('complementary')
const add = (page: Page, label: string) =>
  page.getByRole('button', { name: `Add ${label}`, exact: true }).click()

async function connect(page: Page, from: string, to: string) {
  await node(page, from).click()
  await page.getByLabel('Connect to').selectOption(to)
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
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

test('the rate limiter opens into four types, and the type can be changed', async ({ page }) => {
  const leaky = menu(page).getByRole('button', { name: 'Add Rate limiter: Leaky bucket' })
  await expect(leaky).toBeHidden()

  await menu(page).getByText('Rate limiter').click()
  await expect(menu(page).getByRole('button', { name: /^Add Rate limiter:/ })).toHaveCount(4)
  await leaky.click()
  await expect(node(page, 'limiter')).toContainText('Leaky bucket · 1,000/s')
  await expect(panel(page).getByLabel('Requests that can wait in line')).toBeVisible()

  await panel(page).getByLabel('Type').selectOption({ label: 'Fixed window' })
  await expect(node(page, 'limiter')).toContainText('Fixed window · 1,000/s')
  await expect(panel(page).getByLabel('Window (s)')).toBeVisible()
  await expect(panel(page).getByLabel('Requests that can wait in line')).toHaveCount(0)
})

test('a type can be dragged from the menu', async ({ page }) => {
  await menu(page).getByText('Rate limiter').click()
  await menu(page)
    .getByRole('button', { name: 'Add Rate limiter: Sliding window' })
    .dragTo(page.locator('.react-flow__pane'), { targetPosition: { x: 200, y: 120 } })

  await expect(node(page, 'limiter')).toContainText('Sliding window')
})

test('a load test shows what the limiter refuses', async ({ page }) => {
  await menu(page).getByText('Rate limiter').click()
  await add(page, 'Rate limiter: Token bucket')
  await add(page, 'App server')
  await connect(page, 'users', 'limiter')
  await connect(page, 'limiter', 'app')

  await page.getByRole('button', { name: 'Load', exact: true }).click()
  await page.getByRole('button', { name: 'Run load test' }).click()

  const results = page.getByTestId('load-results')
  await expect(results).toContainText('Rate limiter held requests back')
  await expect(node(page, 'limiter')).toContainText('refusing')
})
