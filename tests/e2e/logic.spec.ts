import { expect, test, type Page } from '@playwright/test'

const nodes = (page: Page) => page.locator('.react-flow__node')
const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`)
const add = (page: Page, label: string) =>
  page.getByRole('button', { name: `Add ${label}`, exact: true }).click()
const run = (page: Page) => page.getByRole('button', { name: /Run tests/ }).click()
const editor = (page: Page, id: string) => page.getByRole('textbox', { name: `Code for ${id}` })
const row = (page: Page, id: string) => page.getByTestId(`test-${id}`)
const saved = (page: Page) => expect(page.getByText('Saved', { exact: true })).toBeVisible()

async function connect(page: Page, from: string, to: string) {
  await node(page, from).click()
  await page.getByLabel('Connect to').selectOption(to)
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
}

/** Users → API gateway, with the gateway's code open. */
async function buildGateway(page: Page) {
  await add(page, 'API gateway')
  await connect(page, 'users', 'gateway')
  await node(page, 'gateway').dblclick()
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

test('the reference solution passes 7 of 7, once the learner agrees to run it', async ({
  page,
}) => {
  await page
    .getByLabel('Project file to import')
    .setInputFiles('examples/streaming-solution.json')
  await run(page)
  const review = page.getByRole('alertdialog')
  await expect(review).toContainText('gateway, cdn, app')
  await expect(page.getByText(/passed/)).toHaveCount(0)

  // Saying no, or reloading, doesn't count as a yes.
  await review.getByRole('button', { name: 'Cancel' }).click()
  await saved(page)
  await page.reload()
  await run(page)
  await review.getByRole('button', { name: 'Run it' }).click()

  await expect(page.getByText('7 of 7 passed')).toBeVisible()
  await expect(row(page, 'video-replay')).toContainText('users → cdn (memory hit)')
  await expect(row(page, 'recommend')).toContainText('(estimate)')

  await node(page, 'app').click()
  await editor(page, 'app').fill('// changed')
  await page.getByRole('button', { name: 'Tests', exact: true }).click()
  await expect(page.getByText('The design has changed since')).toBeVisible()
})

test('an endless loop is stopped, named, and the page stays usable', async ({ page }) => {
  await buildGateway(page)
  await editor(page, 'gateway').fill('async function handle() {\n  while (true) {}\n}')

  const started = page.waitForEvent('worker')
  await run(page)
  const worker = await started
  const stopped = worker.waitForEvent('close')

  // The loop is running now, and the app still responds.
  await add(page, 'Cache')
  await expect(node(page, 'cache')).toBeVisible()

  await expect(page.getByRole('alert')).toContainText(
    "Stopped after 3 seconds: gateway didn't finish during “No token”",
  )
  await stopped

  await node(page, 'gateway').click()
  await editor(page, 'gateway').fill("async function handle() { return { status: 401 } }")
  await run(page)
  await expect(page.getByText('1 of 7 passed')).toBeVisible()
})

test('a mistake in the code points to its component and line', async ({ page }) => {
  await buildGateway(page)
  await editor(page, 'gateway').fill(
    "async function handle(req, send) {\n  return await send('app', req)\n}",
  )
  await run(page)

  await expect(row(page, 'no-token')).toContainText(
    `gateway, line 2: There is no component called "app". gateway can't call anything yet.`,
  )
  await page.getByRole('button', { name: 'Show gateway, line 2' }).first().click()
  await expect(editor(page, 'gateway')).toBeFocused()
})

test('code cannot reach the network or saved work', async ({ page }) => {
  await buildGateway(page)
  await editor(page, 'gateway').fill(`async function handle() {
  const seen = []
  try {
    const request = new XMLHttpRequest()
    request.open('GET', '${new URL(page.url()).origin}/', false)
    request.send()
    seen.push('network reached')
  } catch (error) {
    seen.push(error.name)
  }
  try {
    indexedDB.open('system-sim')
    seen.push('storage reached')
  } catch (error) {
    seen.push(error.name)
  }
  seen.push(self.origin)
  const result = seen.join(', ')
  if (result !== 'NetworkError, SecurityError, null') throw new Error(result)
  return { status: 401 }
}`)
  await run(page)

  await expect(row(page, 'no-token')).toContainText('Passed')
  // The browser reports the request it refused. That is the point.
  problems = problems.filter((problem) => !problem.includes('Content Security Policy'))
})

test('the editor suggests connected ids, keeps its own keys, and is saved', async ({ page }) => {
  await buildGateway(page)
  await add(page, 'App server')
  await connect(page, 'gateway', 'app')
  await node(page, 'gateway').click()

  const code = editor(page, 'gateway')
  await code.fill('')
  await code.pressSequentially("send('")
  await expect(page.getByRole('listbox').getByRole('option', { name: /app/ })).toBeVisible()
  await page.keyboard.press('Escape')

  // Delete and undo belong to the editor here, not to the canvas.
  await page.keyboard.press('Backspace')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(nodes(page)).toHaveCount(3)

  await code.fill('// mine')
  await saved(page)
  await page.reload()
  await node(page, 'gateway').dblclick()
  await expect(editor(page, 'gateway')).toContainText('// mine')
})
