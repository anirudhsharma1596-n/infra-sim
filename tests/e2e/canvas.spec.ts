import { expect, test, type Locator, type Page } from '@playwright/test'

const nodes = (page: Page) => page.locator('.react-flow__node')
const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`)
const edges = (page: Page) => page.locator('.react-flow__edge')
const position = (page: Page, id: string) =>
  node(page, id).evaluate((element) => (element as HTMLElement).style.transform)

const add = (page: Page, label: string) =>
  page.getByRole('button', { name: `Add ${label}`, exact: true }).click()

async function connectFromPanel(page: Page, from: string, to: string) {
  await node(page, from).click()
  await page.getByLabel('Connect to').selectOption(to)
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
}

async function dragBetween(page: Page, from: string, to: string) {
  await node(page, from).locator('.react-flow__handle.source').hover()
  await page.mouse.down()
  const box = (await node(page, to).boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 10 })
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
})

test.afterEach(() => expect(problems).toEqual([]))

test('a design survives a reload', async ({ page }) => {
  await add(page, 'CDN')
  await add(page, 'API gateway')
  await add(page, 'Object storage')
  await connectFromPanel(page, 'users', 'cdn')
  await dragBetween(page, 'users', 'gateway')
  await dragBetween(page, 'cdn', 'storage')
  await expect(edges(page)).toHaveCount(3)
  const before = await position(page, 'storage')
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()

  await page.reload()

  await expect(nodes(page)).toHaveCount(4)
  await expect(edges(page)).toHaveCount(3)
  expect(await position(page, 'storage')).toBe(before)
})

test('a component can be dragged from the palette', async ({ page }) => {
  await page
    .getByRole('button', { name: 'Add Cache' })
    .dragTo(page.locator('.react-flow__pane'), { targetPosition: { x: 120, y: 120 } })

  await expect(node(page, 'cache')).toBeVisible()
})

test('a refused connection says why', async ({ page }) => {
  await add(page, 'Database')

  await connectFromPanel(page, 'users', 'db')
  await expect(page.getByRole('alert')).toContainText(
    'Users can only call the CDN, the API gateway, a load balancer, a rate limiter or a WebSocket, not Database.',
  )

  await page.getByRole('button', { name: 'Dismiss message' }).click()
  await dragBetween(page, 'db', 'users')
  await expect(page.getByRole('alert')).toContainText('Nothing calls Users')
  await expect(edges(page)).toHaveCount(0)
})

test('deleting is one undo step, and Users stays', async ({ page }) => {
  await add(page, 'CDN')
  await connectFromPanel(page, 'users', 'cdn')

  await node(page, 'cdn').click()
  await page.keyboard.press('Backspace')
  await expect(nodes(page)).toHaveCount(1)
  await expect(edges(page)).toHaveCount(0)

  await page.keyboard.press('ControlOrMeta+z')
  await expect(nodes(page)).toHaveCount(2)
  await expect(edges(page)).toHaveCount(1)

  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect(nodes(page)).toHaveCount(1)

  await node(page, 'users').click()
  await page.keyboard.press('Backspace')
  await expect(nodes(page)).toHaveCount(1)
})

test('moves can be undone, whether dragged or made with arrow keys', async ({ page }) => {
  const undo = page.getByRole('button', { name: 'Undo' })
  await add(page, 'CDN')
  const start = await position(page, 'cdn')

  const box = (await node(page, 'cdn').boundingBox())!
  await page.mouse.move(box.x + 40, box.y + 20)
  await page.mouse.down()
  await page.mouse.move(box.x + 200, box.y + 90, { steps: 12 })
  await page.mouse.up()
  const dragged = await position(page, 'cdn')
  expect(dragged).not.toBe(start)

  await node(page, 'cdn').click()
  await page.keyboard.press('ArrowRight')
  expect(await position(page, 'cdn')).not.toBe(dragged)

  await undo.click()
  expect(await position(page, 'cdn')).toBe(dragged)
  await undo.click()
  expect(await position(page, 'cdn')).toBe(start)
})

test('an exported design can be imported again', async ({ page }) => {
  await add(page, 'CDN')
  await connectFromPanel(page, 'users', 'cdn')
  await page.getByRole('button', { name: 'More' }).click()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export' }).click(),
  ])

  await node(page, 'cdn').click()
  await page.getByRole('button', { name: 'Delete component' }).click()
  await expect(nodes(page)).toHaveCount(1)

  await page.getByLabel('Project file to import').setInputFiles(await download.path())
  await expect(nodes(page)).toHaveCount(2)
  await expect(edges(page)).toHaveCount(1)
})

test('a bad file is refused and the design is kept', async ({ page }) => {
  await add(page, 'CDN')

  await page.getByLabel('Project file to import').setInputFiles({
    name: 'broken.json',
    mimeType: 'application/json',
    buffer: Buffer.from('not json'),
  })

  await expect(page.getByRole('alert')).toContainText("That file isn't valid JSON.")
  await expect(nodes(page)).toHaveCount(2)
})

test('each menu has its own icon colour, on the box and in the menu', async ({ page }) => {
  await add(page, 'API gateway')
  await add(page, 'Database')
  await add(page, 'LLM')

  const colour = (scope: Locator) =>
    scope.locator('[data-group]').evaluate((element) => getComputedStyle(element).color)
  const boxes = await Promise.all(
    ['users', 'gateway', 'db', 'ai'].map((id) => colour(node(page, id))),
  )
  expect(new Set(boxes).size).toBe(4)

  const menu = (label: string) => page.getByRole('button', { name: `Add ${label}`, exact: true })
  expect(await colour(menu('API gateway'))).toBe(boxes[1])
  expect(await colour(menu('CDN'))).toBe(boxes[1])
  expect(await colour(menu('LLM'))).toBe(boxes[3])

  // The dark theme has its own shades.
  await page.getByRole('button', { name: /Switch to (dark|light) theme/ }).click()
  await expect.poll(() => colour(node(page, 'gateway'))).not.toBe(boxes[1])
})
