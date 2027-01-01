import { expect, test, type Page } from '@playwright/test'

const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`)
const details = (page: Page) => page.getByRole('complementary')
const tab = (page: Page, name: string) => details(page).getByRole('button', { name, exact: true })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

let problems: string[]

test.beforeEach(async ({ page }) => {
  problems = []
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) problems.push(message.text())
  })
  await page.goto('/#/shortener')
  await expect(page.locator('.react-flow__node')).toHaveCount(1)
})

test.afterEach(() => expect(problems).toEqual([]))

test('the panel shows the goals, and how to build on its own tab', async ({ page }) => {
  await expect(tab(page, 'Goals')).toHaveAttribute('aria-pressed', 'true')
  await expect(details(page)).toContainText('Build a link shortener')
  await expect(details(page).getByRole('region', { name: 'Stars' })).toBeVisible()
  await expect(details(page)).not.toContainText('How to build')

  await tab(page, 'Help').click()

  await expect(details(page)).toContainText('How to build')
  await expect(details(page)).toContainText('How stars are judged')
  await expect(details(page)).not.toContainText('Build a link shortener')
})

test('a selected box has a tab of its own, and the goals are one click away', async ({ page }) => {
  await button(page, 'Add Cache').click()
  await expect(tab(page, 'Cache')).toHaveAttribute('aria-pressed', 'true')
  await expect(details(page).getByRole('region', { name: 'Settings' })).toBeVisible()

  await tab(page, 'Goals').click()
  await expect(details(page)).toContainText('Build a link shortener')
  await expect(node(page, 'cache')).toHaveClass(/selected/)

  await node(page, 'cache').click()
  await expect(tab(page, 'Cache')).toHaveAttribute('aria-pressed', 'true')

  await button(page, 'Delete component').click()
  await expect(tab(page, 'Cache')).toHaveCount(0)
  await expect(tab(page, 'Goals')).toHaveAttribute('aria-pressed', 'true')
})

test('checking the stars from the top bar shows the result', async ({ page }) => {
  await tab(page, 'Help').click()

  await button(page, 'Check my stars').click()

  await expect(tab(page, 'Goals')).toHaveAttribute('aria-pressed', 'true')
  await expect(details(page).getByTestId('star-1')).toContainText('fail')
  await expect(button(page, 'Show solution')).toBeEnabled()
})

test('a canvas without stars has no button for them', async ({ page }) => {
  await page.goto('/#/blank')
  await expect(button(page, 'Undo')).toBeVisible()
  await expect(button(page, 'Check my stars')).toHaveCount(0)
})

test('the ⋯ menu closes on Escape and on a click elsewhere', async ({ page }) => {
  const more = button(page, 'More')
  await more.click()
  await expect(button(page, 'Import')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(button(page, 'Import')).toHaveCount(0)
  await expect(more).toBeFocused()

  await more.click()
  await page.locator('.react-flow__pane').click()
  await expect(button(page, 'Export')).toHaveCount(0)
})

test('the top bar fits a narrow window', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 })

  await expect(button(page, 'Check my stars')).toBeInViewport({ ratio: 1 })
  const extra = await page.evaluate(() => ({
    wide: document.documentElement.scrollWidth - window.innerWidth,
    tall: document.documentElement.scrollHeight - window.innerHeight,
  }))
  expect(extra.wide).toBeLessThanOrEqual(0)
  expect(extra.tall).toBeLessThanOrEqual(0)
})
