import { expect, test, type Page } from '@playwright/test'
import { solution } from '../../src/labs/hashing/solution.ts'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Code for shardFor' })
const results = (page: Page) => page.getByTestId('lab-results')
const moved = (page: Page) => page.getByTestId('moved')
const run = (page: Page) => page.getByRole('button', { name: '▶ Run', exact: true }).click()

async function openLab(page: Page) {
  await page.getByRole('link', { name: 'Consistent hashing' }).click()
  await expect(editor(page)).toBeVisible()
}

let problems: string[]

test.beforeEach(async ({ page }) => {
  problems = []
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) problems.push(message.text())
  })
  await page.goto('/')
  await expect(page.locator('.react-flow__node')).toHaveCount(1)
})

test.afterEach(() => expect(problems).toEqual([]))

test('the menu opens the lab, and Back returns to the canvas', async ({ page }) => {
  await openLab(page)
  await expect(page.getByRole('heading', { name: 'Consistent hashing' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0)

  await page.goBack()

  await expect(page.locator('.react-flow__node')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible()
})

test('the starter spreads keys but moves most of them', async ({ page }) => {
  await openLab(page)
  await run(page)

  await expect(results(page)).toContainText('3 of 5 tests pass')
  await page.getByRole('button', { name: 'Add a server' }).click()
  await expect(moved(page)).toContainText(/Going from 4 to 5 servers moved [7-9]\d\d of 1,000 keys/)
})

test('a hash ring passes every test and moves few keys', async ({ page }) => {
  await openLab(page)
  await editor(page).fill(solution)
  await run(page)

  await expect(results(page)).toContainText('5 of 5 tests pass')
  await expect(page.getByTestId('load')).toHaveCount(4)
  await page.getByRole('button', { name: 'Add a server' }).click()
  await expect(page.getByTestId('load')).toHaveCount(5)
  await expect(moved(page)).toContainText(/moved [1-3]\d\d of 1,000 keys/)
})

test('the code is kept after a reload, and does not touch the design', async ({ page }) => {
  await openLab(page)
  await editor(page).fill('// my own attempt')
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()

  await page.reload()

  await expect(editor(page)).toHaveText('// my own attempt')
  await page.getByRole('link', { name: 'Streaming service' }).click()
  await expect(page.locator('.react-flow__node')).toHaveCount(1)
})

test('an endless loop is stopped and the lab stays usable', async ({ page }) => {
  await openLab(page)
  await editor(page).fill('function shardFor() { while (true) {} }')
  await run(page)

  await expect(results(page)).toContainText('ran too long', { timeout: 15_000 })
  await editor(page).fill(solution)
  await run(page)
  await expect(results(page)).toContainText('5 of 5 tests pass')
})

test('a mistake names its line', async ({ page }) => {
  await openLab(page)
  await editor(page).fill('function shardFor(key, servers) {\n  return nothing\n}')
  await run(page)

  await expect(results(page)).toContainText('Line 2: nothing is not defined')
})

test('adding a component from the lab goes to the canvas', async ({ page }) => {
  await openLab(page)
  await page.getByRole('button', { name: 'Add Cache' }).click()

  await expect(page.locator('.react-flow__node[data-id="cache"]')).toBeVisible()
})

test('a menu can be folded, and stays folded on the other screen', async ({ page }) => {
  await page.getByText('Cloud', { exact: true }).click()
  await expect(page.getByRole('button', { name: 'Add CDN' })).toBeHidden()

  await openLab(page)

  await expect(page.getByRole('button', { name: 'Add CDN' })).toBeHidden()
})

test('the lab opens with the keyboard, and the page does not scroll', async ({ page }) => {
  await page.getByRole('link', { name: 'Consistent hashing' }).focus()
  await page.keyboard.press('Enter')
  await run(page)
  await expect(results(page)).toContainText('tests pass')

  const extra = await page.evaluate(
    () => document.documentElement.scrollHeight - window.innerHeight,
  )
  expect(extra).toBeLessThanOrEqual(0)
})
