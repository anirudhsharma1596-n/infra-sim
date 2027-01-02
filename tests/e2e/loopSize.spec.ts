import { expect, test, type Locator, type Page } from '@playwright/test'
import { open } from './open.ts'

const nodes = (page: Page) => page.locator('.react-flow__node')
const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`)
const grip = (page: Page) => page.getByRole('button', { name: 'Resize Agent Loop', exact: true })
const tab = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()

/** A box's size on the canvas itself, whatever the zoom. */
const size = (box: Locator) =>
  box.evaluate((element: HTMLElement) => ({
    width: element.offsetWidth,
    height: element.offsetHeight,
  }))

/** Where a box is on the canvas itself. */
const place = (box: Locator) =>
  box.evaluate((element: HTMLElement) => {
    const { m41: x, m42: y } = new DOMMatrix(getComputedStyle(element).transform)
    return { x, y }
  })

/** Drags the corner of the loop by this much of the screen. */
async function drag(page: Page, dx: number, dy: number) {
  const box = (await grip(page).boundingBox())!
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 8 })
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
  await expect(nodes(page)).toHaveCount(1)
  await open(page, 'Blank canvas')
  await tab(page, 'Requests')
  await page.getByRole('button', { name: 'Load loop example' }).click()
  await expect(grip(page)).toBeVisible()
})

test.afterEach(() => expect(problems).toEqual([]))

test('the Agent Loop is dragged bigger and smaller by its corner', async ({ page }) => {
  const loop = node(page, 'loop')
  const first = node(page, 'order-lookup')
  const beside = node(page, 'db')
  const fitted = await size(loop)
  const [firstWas, besideWas] = [await place(first), await place(beside)]
  await page.getByRole('button', { name: 'Run requests' }).click()
  await tab(page, 'Trace')

  await drag(page, 90, 110)
  const big = await size(loop)
  expect(big.width).toBeGreaterThan(fitted.width + 40)
  expect(big.height).toBeGreaterThan(fitted.height + 40)
  // Its boxes spread out, and what is beside it moves along.
  expect((await place(first)).x).toBeGreaterThan(firstWas.x)
  expect((await place(beside)).x).toBeCloseTo(besideWas.x + big.width - fitted.width, 0)
  // Only the picture changed: the run still counts, and the panel stays where it was.
  await expect(page.getByRole('list', { name: 'Moves' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled()

  // One drag is one step to undo.
  await page.getByRole('button', { name: 'Undo' }).click()
  expect(await size(loop)).toEqual(fitted)
  expect(await place(beside)).toEqual(besideWas)
  await page.getByRole('button', { name: 'Redo' }).click()
  expect(await size(loop)).toEqual(big)

  // It is saved with the design.
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await page.reload()
  await expect(grip(page)).toBeVisible()
  expect(await size(loop)).toEqual(big)

  await drag(page, -2000, -2000)
  expect(await size(loop)).toEqual(fitted)
  expect(await place(beside)).toEqual(besideWas)
})

test('a double click, the arrow keys and Enter resize it too', async ({ page }) => {
  const loop = node(page, 'loop')
  const fitted = await size(loop)
  const where = await place(loop)

  await grip(page).focus()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowRight')
  expect(await size(loop)).toEqual({ width: fitted.width + 20, height: fitted.height + 40 })
  expect(await place(loop)).toEqual(where)
  await page.keyboard.press('Enter')
  expect(await size(loop)).toEqual(fitted)

  await drag(page, 0, 120)
  expect((await size(loop)).height).toBeGreaterThan(fitted.height)
  await grip(page).dblclick()
  expect(await size(loop)).toEqual(fitted)
})
