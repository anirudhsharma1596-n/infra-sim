import { expect, test, type Page } from '@playwright/test'

const card = (page: Page, name: string) => page.getByRole('link', { name, exact: true })
const path = (page: Page) => page.getByRole('navigation', { name: 'Breadcrumb' })
const boxes = (page: Page) => page.getByRole('navigation', { name: 'Components' })
const heading = (page: Page) => page.getByRole('heading', { name: 'Problems' })

let problems: string[]

test.beforeEach(async ({ page }) => {
  problems = []
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) problems.push(message.text())
  })
  await page.goto('/')
  await expect(heading(page)).toBeVisible()
})

test.afterEach(() => expect(problems).toEqual([]))

test('the app starts with everything there is to work on', async ({ page }) => {
  for (const group of ['System design', 'AI', 'Distributed systems', 'DSA']) {
    await expect(page.getByRole('region', { name: group })).toBeVisible()
  }
  await expect(page.getByRole('main').getByRole('link')).toHaveCount(15)
  // Only the four challenges give stars.
  await expect(card(page, 'URL shortener')).toContainText('0 of 3 stars')
  await expect(card(page, 'Blank canvas')).not.toContainText('stars')
  await expect(card(page, 'Bloom filter')).not.toContainText('stars')
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0)
  await expect(path(page)).toHaveCount(0)
})

test('a card opens its canvas, and the header leads back', async ({ page }) => {
  await card(page, 'URL shortener').click()

  await expect(page).toHaveURL(/#\/shortener$/)
  await expect(path(page)).toContainText('URL shortener')
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible()
  await expect(boxes(page).getByRole('button')).toHaveCount(18)
  await expect(boxes(page).getByRole('link')).toHaveCount(0)

  await path(page).getByRole('link', { name: 'Problems' }).click()
  await expect(heading(page)).toBeVisible()
  await card(page, 'Streaming service').click()
  await page.getByRole('link', { name: 'System Sim' }).click()
  await expect(heading(page)).toBeVisible()
})

test('the page itself does not scroll on a small screen', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 500 })
  await card(page, 'Top K').scrollIntoViewIfNeeded()

  const extra = await page.evaluate(
    () => document.documentElement.scrollHeight - window.innerHeight,
  )
  expect(extra).toBeLessThanOrEqual(0)
})
