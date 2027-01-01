import { expect, test, type Page } from '@playwright/test'
import { open } from './open.ts'

const nodes = (page: Page) => page.locator('.react-flow__node')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const stars = (page: Page) => page.getByRole('region', { name: 'Stars' })
const star = (page: Page, number: number) => page.getByTestId(`star-${number}`)
const path = (page: Page) => page.getByRole('navigation', { name: 'Breadcrumb' })
const card = (page: Page, name: string) => page.getByRole('link', { name, exact: true })
const home = (page: Page) => page.getByRole('link', { name: 'System Sim' }).click()
const solution = (page: Page) => page.getByRole('dialog', { name: 'One way to solve it' })

async function checkStars(page: Page) {
  await button(page, 'Check my stars').click()
  await expect(button(page, 'Check my stars')).toBeEnabled()
}

/** How far the page itself can scroll, which should be not at all. */
const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)

let problems: string[]

test.beforeEach(async ({ page }) => {
  problems = []
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) problems.push(message.text())
  })
  await page.goto('/#/chatbot')
  await expect(nodes(page)).toHaveCount(4)
})

test.afterEach(() => expect(problems).toEqual([]))

test('shows the goals, and keeps the solution shut until a first check', async ({ page }) => {
  await expect(star(page, 2)).toContainText('At 50 requests a second')
  await expect(star(page, 3)).toContainText('$2,300 a month or less')
  await expect(button(page, 'Show solution')).toBeDisabled()

  await checkStars(page)

  await expect(stars(page)).toContainText('0 of 3 stars')
  await expect(star(page, 1)).toContainText('Tests 2, 3 and 5 fail.')
  await expect(star(page, 2)).toContainText('not checked')
  await expect(button(page, 'Show solution')).toBeEnabled()
  await expect(path(page)).toContainText('0 of 3 stars')
  expect(await overflow(page)).toBeLessThanOrEqual(0)
})

test('the solution can be read, loaded and undone, and its stars are marked', async ({ page }) => {
  await checkStars(page)
  await button(page, 'Show solution').click()
  await expect(solution(page)).toContainText("await send('lb', req)")
  await expect(solution(page)).toContainText('Availability zones: 2')

  await button(page, 'Load it onto the canvas').click()

  await expect(solution(page)).toHaveCount(0)
  await expect(nodes(page)).toHaveCount(6)
  await expect(stars(page)).toContainText('Your design changed since this check.')
  await checkStars(page)
  await expect(stars(page)).toContainText('3 of 3 stars')
  await expect(stars(page)).toContainText('Earned after seeing the solution.')
  expect(await overflow(page)).toBeLessThanOrEqual(0)

  await button(page, 'Undo').click()
  await expect(nodes(page)).toHaveCount(4)
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()

  await page.reload()
  await expect(path(page)).toContainText('3 of 3 stars, after seeing the solution')
  await expect(button(page, 'Show solution')).toBeEnabled()
  // A better design once seen is not forgotten for a worse one.
  await checkStars(page)
  await expect(stars(page)).toContainText('0 of 3 stars')
  await home(page)
  await expect(card(page, 'Chatbot forgets')).toContainText('3 of 3 stars, after seeing the solution')
})

test('code from a file is asked about beside the button', async ({ page }) => {
  await page
    .getByLabel('Project file to import')
    .setInputFiles('examples/url-shortener-solution.json')
  await expect(nodes(page)).toHaveCount(6)
  await page.getByRole('button', { name: 'Dismiss message' }).click()

  await button(page, 'Check my stars').click()
  const question = page.getByRole('alertdialog')
  await expect(question).toBeInViewport()
  await expect(page.getByRole('complementary').getByRole('alertdialog')).toBeVisible()
  await question.getByRole('button', { name: 'Run it' }).click()

  await expect(stars(page)).toContainText('3 of 3 stars')
  await expect(stars(page)).not.toContainText('after seeing the solution')
  await home(page)
  await expect(card(page, 'URL shortener')).toContainText('3 of 3 stars')
  await expect(card(page, 'Online shop')).toContainText('0 of 3 stars')
})

test('the solution is shown in the language chosen', async ({ page }) => {
  await page.locator('.react-flow__node[data-id="app"]').click()
  await button(page, 'Code').click()
  await page.getByLabel('Language').selectOption('python')
  await page.locator('.react-flow__pane').click({ position: { x: 10, y: 10 } })

  await checkStars(page)
  await button(page, 'Show solution').click()

  await expect(solution(page)).toContainText('Code (Python)')
  await expect(solution(page)).toContainText("return await send('lb', req)")
  await expect(solution(page)).toContainText('async def handle')
  await page.keyboard.press('Escape')
  await expect(solution(page)).toHaveCount(0)
})

test('the blank canvas has no stars', async ({ page }) => {
  await open(page, 'Blank canvas')

  await expect(path(page)).toContainText('Blank canvas')
  await expect(
    page.getByRole('complementary').getByRole('heading', { name: 'Requests' }),
  ).toBeVisible()
  await expect(stars(page)).toHaveCount(0)
})
