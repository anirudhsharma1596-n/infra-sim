import { expect, test, type Page } from '@playwright/test'
import { open } from './open.ts'

const nodes = (page: Page) => page.locator('.react-flow__node')
const requests = (page: Page) => page.getByRole('region', { name: 'Requests' })
const moves = (page: Page) => page.getByRole('list', { name: 'Moves' }).getByRole('button')
const picked = (page: Page) => page.getByRole('region', { name: 'The picked move' })
const tab = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
/** The arrows shown inside loops, and what is crossing an arrow. */
const inside = (page: Page) => page.locator('.react-flow__edge.inside-loop')
const token = (page: Page) => page.getByTestId('trace-token')
const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`)
/** The line of an arrow or a connection. */
const line = (page: Page, id: string) =>
  page.locator(`.react-flow__edge[data-id="${id}"] .react-flow__edge-path`)

/** The blank canvas with the approval example run. */
async function runApproval(page: Page) {
  await open(page, 'Blank canvas')
  await tab(page, 'Requests')
  await requests(page).getByRole('button', { name: 'Load approval example' }).click()
  await expect(nodes(page)).toHaveCount(7)
  await page.getByRole('button', { name: 'Run requests' }).click()
  await expect(page.getByText('2 of 2 passed')).toBeVisible()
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

test('one request is followed move by move, with what each box got and gave', async ({ page }) => {
  await runApproval(page)
  await page.getByRole('button', { name: 'Trace 1. refund', exact: true }).click()

  await expect(page.getByText('Move 1 of 18')).toBeVisible()
  await expect(moves(page)).toHaveCount(18)
  await expect(moves(page).first()).toContainText('Users → sends to API gateway')
  await expect(moves(page).nth(3)).toContainText('✗ 503')
  await expect(moves(page).nth(9)).toContainText('A person says yes to Refund')
  await expect(page.getByText('After the user had an answer')).toBeVisible()
  await expect(moves(page).last()).toContainText('API gateway finishes · 200')

  // Order lookup asks the database, and what comes back is shown with it.
  await moves(page).nth(5).click()
  await expect(picked(page).getByRole('region', { name: 'Database gets' })).toContainText(
    '"key": "order:7"',
  )
  await expect(
    picked(page).getByRole('region', { name: 'Database gives back · 200' }),
  ).toContainText('"total": 40')

  // The next one is the answer on its way back, part of the same call.
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByText('Move 7 of 18')).toBeVisible()
  await expect(moves(page).nth(6)).toHaveAttribute('aria-current', 'step')
  await expect(picked(page).getByRole('region', { name: 'Database gets' })).toBeVisible()
  await page.getByRole('button', { name: 'Previous' }).click()
  await expect(page.getByText('Move 6 of 18')).toBeVisible()

  // Stepping past what can be seen brings the picked move into view.
  for (let move = 6; move < 18; move++) await page.getByRole('button', { name: 'Next' }).click()
  await expect(moves(page).last()).toHaveAttribute('aria-current', 'step')
  await expect(moves(page).last()).toBeInViewport()
})

test('before a run the tab says what to do, and it says when a run is out of date', async ({
  page,
}) => {
  await open(page, 'Blank canvas')
  await tab(page, 'Trace')
  await expect(page.getByText('Run the requests, then follow one here')).toBeVisible()

  await tab(page, 'Requests')
  await requests(page).getByRole('button', { name: 'Load approval example' }).click()
  await expect(nodes(page)).toHaveCount(7)
  await page.getByRole('button', { name: 'Run requests' }).click()
  await expect(page.getByText('2 of 2 passed')).toBeVisible()
  await tab(page, 'Trace')
  await page.getByRole('combobox', { name: 'Request' }).selectOption('2. refund, again')
  await expect(page.getByText(/^Move 1 of \d+$/)).toBeVisible()
  await expect(page.getByText('The design has changed since this run')).toHaveCount(0)

  await tab(page, 'Requests')
  await requests(page).getByRole('button', { name: 'Load loop example' }).click()
  await tab(page, 'Trace')
  await expect(page.getByText('The design has changed since this run')).toBeVisible()
})

test('a loop shows arrows from its numbers, and the data moves over them', async ({ page }) => {
  await runApproval(page)
  // The way in, from each step to the next, and the way back.
  await expect(inside(page)).toHaveCount(4)
  await expect(page.getByLabel('refund leads to ai in loop')).toHaveCount(1)
  const connections = page.locator('.react-flow__edge:not(.inside-loop)')
  await expect(connections).toHaveCount(4)
  await expect(token(page)).toHaveCount(0)

  await page.getByRole('button', { name: 'Trace 1. refund', exact: true }).click()
  await expect(token(page)).toHaveText(/question/)
  await expect(node(page, 'gateway').locator('.ring-flow')).toHaveCount(1)
  // What the data crosses keeps its line, and it is lit.
  await expect(line(page, 'users->gateway')).not.toHaveCSS('stroke', 'none')

  // A message to the first step takes the arrow into the loop.
  await moves(page).nth(2).click()
  await expect(token(page)).toHaveCount(1)
  await expect(node(page, 'order-lookup').locator('.ring-flow')).toHaveCount(1)
  await expect(line(page, 'in:loop>order-lookup@loop')).not.toHaveCSS('stroke', 'none')

  // What a step gives back waits at its box until the next one is given it.
  await moves(page).nth(7).click()
  await expect(token(page)).toHaveCount(0)
  await expect(node(page, 'order-lookup').getByTestId('trace-note')).toContainText('gives back')
  await moves(page).nth(9).click()
  await expect(node(page, 'refund').getByTestId('trace-note')).toHaveText('a person says yes')

  // Neither an arrow inside a loop nor the moving data changes the design.
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(nodes(page)).toHaveCount(1)
  await page.getByRole('button', { name: 'Redo' }).click()
  await expect(nodes(page)).toHaveCount(7)
  await expect(connections).toHaveCount(4)

  // Another tab takes the data off the canvas, and leaves the arrows.
  await tab(page, 'Requests')
  await expect(token(page)).toHaveCount(0)
  await expect(inside(page)).toHaveCount(4)
})

test('Play goes through the moves, Pause stops them, and a changed design can’t be played', async ({
  page,
}) => {
  await runApproval(page)
  await page.getByRole('button', { name: 'Trace 1. refund', exact: true }).click()
  await page.getByRole('button', { name: 'Speed 1×' }).click()
  await expect(page.getByRole('button', { name: 'Speed 2×' })).toBeVisible()

  await page.getByRole('button', { name: 'Play' }).click()
  await expect(page.getByText(/^Move ([3-9]|1\d) of 18$/)).toBeVisible()
  await page.getByRole('button', { name: 'Pause' }).click()
  const where = await page.getByText(/^Move \d+ of 18$/).textContent()
  await page.waitForTimeout(1500)
  await expect(page.getByText(/^Move \d+ of 18$/)).toHaveText(where!)

  // Played to the end it stops, and Play starts it over.
  await moves(page).nth(16).click()
  await page.getByRole('button', { name: 'Play' }).click()
  await expect(page.getByText('Move 18 of 18')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible()
  await page.getByRole('button', { name: 'Play' }).click()
  await expect(page.getByText('Move 1 of 18')).toBeVisible()
  await page.getByRole('button', { name: 'Pause' }).click()

  await tab(page, 'Requests')
  await requests(page).getByRole('button', { name: 'Load loop example' }).click()
  await tab(page, 'Trace')
  await expect(page.getByRole('button', { name: 'Play' })).toBeDisabled()
  await expect(token(page)).toHaveCount(0)
})

test('pointing at the data on the canvas opens all of it', async ({ page }) => {
  await runApproval(page)
  await page.getByRole('button', { name: 'Trace 1. refund', exact: true }).click()
  const whole = page.getByRole('tooltip')
  await expect(whole).toHaveCount(0)

  await token(page).hover()
  await expect(whole).toContainText('API gateway gets')
  await expect(whole).toContainText('"question": "Please refund my order"')
  await page.mouse.move(0, 0)
  await expect(whole).toHaveCount(0)

  // What waits at a box opens the same way, and from the keyboard too.
  await moves(page).nth(7).click()
  const note = node(page, 'order-lookup').getByTestId('trace-note')
  await note.hover()
  await expect(whole).toContainText('Order lookup gives back · 200')
  await expect(whole).toContainText('"total": 40')
  await page.mouse.move(0, 0)
  await expect(whole).toHaveCount(0)
  await note.focus()
  await expect(whole).toContainText('"total": 40')
  await page.keyboard.press('Escape')
  await expect(whole).toHaveCount(0)
})

test('playing waits while the data is open, and goes on after', async ({ page }) => {
  await runApproval(page)
  await page.getByRole('button', { name: 'Trace 1. refund', exact: true }).click()
  // The slowest speed, so that each move is still long enough to point at.
  await page.getByRole('button', { name: 'Speed 1×' }).click()
  await page.getByRole('button', { name: 'Speed 2×' }).click()
  await page.getByRole('button', { name: 'Play' }).click()
  await token(page).hover()
  await expect(page.getByRole('tooltip')).toBeVisible()

  const move = page.getByText(/^Move \d+ of 18$/)
  const where = (await move.textContent())!
  // Longer than a move is shown for, at this speed.
  await page.waitForTimeout(3000)
  await expect(move).toHaveText(where)
  await page.mouse.move(0, 0)
  await expect(move).not.toHaveText(where)
})
