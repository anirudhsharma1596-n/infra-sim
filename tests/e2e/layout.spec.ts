import { expect, test, type Locator, type Page } from '@playwright/test'
import { open } from './open.ts'

const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`)
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const panel = (page: Page) => page.getByRole('complementary')
const dock = (page: Page) => page.getByRole('region', { name: 'Code and tests' })
const widthHandle = (page: Page) =>
  page.getByRole('separator', { name: 'Width of the right panel' })
const heightHandle = (page: Page) =>
  page.getByRole('separator', { name: 'Height of the bottom panel' })

const width = async (locator: Locator) => Math.round((await locator.boundingBox())!.width)
const height = async (locator: Locator) => Math.round((await locator.boundingBox())!.height)
const middle = async (locator: Locator) => {
  const box = (await locator.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

async function drag(page: Page, handle: Locator, dx: number, dy: number) {
  const from = await middle(handle)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 5 })
  await page.mouse.up()
}

let problems: string[]

test.beforeEach(async ({ page }) => {
  problems = []
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) problems.push(message.text())
  })
  await page.goto('/#/streaming')
  await expect(page.locator('.react-flow__node')).toHaveCount(1)
})

test.afterEach(() => expect(problems).toEqual([]))

test('the bottom panel stays closed until something in it is wanted', async ({ page }) => {
  await expect(button(page, 'Show')).toBeVisible()
  await expect(heightHandle(page)).toHaveCount(0)
  expect(await height(dock(page))).toBeLessThan(60)

  await button(page, 'Tests').click()
  await expect(page.getByText('Run the tests to check your design.')).toBeVisible()

  await button(page, 'Hide').click()
  await button(page, 'Run tests').click()
  await expect(page.getByText(/passed/)).toBeVisible()
})

test('a box with code opens it on a double click, not on a click', async ({ page }) => {
  await button(page, 'Add API gateway').click()
  await node(page, 'gateway').click()
  expect(await height(dock(page))).toBeLessThan(60)

  await node(page, 'gateway').dblclick()

  await expect(page.getByRole('textbox', { name: 'Code for gateway' })).toBeVisible()
})

test('what is in the middle of the canvas stays there', async ({ page }) => {
  const canvas = page.locator('.react-flow')
  const offset = async () =>
    (await middle(node(page, 'users'))).y - (await middle(canvas)).y
  const before = await offset()

  await button(page, 'Tests').click()

  await expect.poll(async () => Math.abs((await offset()) - before)).toBeLessThan(3)
})

test('the right panel can be dragged, between its limits, and stays so', async ({ page }) => {
  const usual = await width(panel(page))

  await drag(page, widthHandle(page), -80, 0)
  expect(await width(panel(page))).toBe(usual + 80)

  await drag(page, widthHandle(page), -900, 0)
  expect(await width(panel(page))).toBe(560)
  await drag(page, widthHandle(page), 900, 0)
  expect(await width(panel(page))).toBe(240)

  await page.reload()
  await expect(page.locator('.react-flow__node')).toHaveCount(1)
  expect(await width(panel(page))).toBe(240)

  await widthHandle(page).dblclick()
  expect(await width(panel(page))).toBe(usual)
})

test('the bottom panel can be dragged, and leaves some canvas', async ({ page }) => {
  await button(page, 'Tests').click()
  const usual = await height(dock(page))

  await drag(page, heightHandle(page), 0, -60)
  expect(await height(dock(page))).toBe(usual + 60)

  await drag(page, heightHandle(page), 0, -900)
  expect(await height(page.locator('.react-flow'))).toBe(120)
  await drag(page, heightHandle(page), 0, 900)
  expect(await height(dock(page))).toBe(160)

  // It keeps that height on another tab.
  await button(page, 'Load').click()
  expect(await height(dock(page))).toBe(160)
})

test('both handles work from the keyboard', async ({ page }) => {
  const usual = await width(panel(page))
  await widthHandle(page).focus()
  await page.keyboard.press('ArrowLeft')
  await expect.poll(() => width(panel(page))).toBe(usual + 24)
  await page.keyboard.press('End')
  await expect(widthHandle(page)).toHaveAttribute('aria-valuenow', '560')

  await button(page, 'Tests').click()
  await heightHandle(page).focus()
  await page.keyboard.press('Home')
  await expect.poll(() => height(dock(page))).toBe(160)
  await page.keyboard.press('ArrowUp')
  await expect.poll(() => height(dock(page))).toBe(184)
})

test('a smaller window shrinks a wide panel, and the page does not scroll', async ({ page }) => {
  await drag(page, widthHandle(page), -900, 0)

  await page.setViewportSize({ width: 900, height: 600 })

  await expect.poll(() => width(panel(page))).toBe(405)
  const extra = await page.evaluate(() => ({
    wide: document.documentElement.scrollWidth - window.innerWidth,
    tall: document.documentElement.scrollHeight - window.innerHeight,
  }))
  expect(extra.wide).toBeLessThanOrEqual(0)
  expect(extra.tall).toBeLessThanOrEqual(0)
})

test('the Load tab shows results first, and folds its settings away', async ({ page }) => {
  await open(page, 'URL shortener')
  await button(page, 'Load').click()
  const rate = page.getByLabel('Requests per second (peak)')
  const settings = button(page, 'Traffic and failures')
  await expect(rate).toBeVisible()

  await button(page, 'Run load test').click()

  await expect(page.getByTestId('headlines')).toContainText('Errors')
  await expect(rate).toBeHidden()
  await expect(page.getByTestId('traffic-line')).toContainText('requests/s')
  await expect(page.getByTestId('load-results')).toBeInViewport()

  await settings.click()
  await rate.fill('10')
  await expect(page.getByText('Something has changed since')).toBeVisible()
  await expect(rate).toBeVisible()
})
