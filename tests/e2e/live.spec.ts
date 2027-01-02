import { expect, test, type Page } from '@playwright/test'
import { asFile, twoServerProject } from './twoServers.ts'

const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`)
const tab = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
const live = (page: Page) => page.getByTestId('live-run')
const events = (page: Page) => page.getByTestId('events')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const inspector = (page: Page) => page.getByRole('region', { name: 'Change it now' })

const second = async (page: Page) =>
  Number((await live(page).getByText(/^Second \d+ of 600$/).textContent())!.split(' ')[1])

/** The two-server solution, imported and approved, with a live run playing. */
async function startLive(page: Page) {
  await page.getByLabel('Project file to import').setInputFiles(asFile(twoServerProject()))
  await page.getByRole('button', { name: 'Dismiss message' }).click()
  await tab(page, 'Load')
  await button(page, 'Start live run').click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Run it' }).click()
  await expect(live(page)).toBeVisible()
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
  await startLive(page)
})

test.afterEach(() => expect(problems).toEqual([]))

test('the lines move only while the run is playing', async ({ page }) => {
  const moving = page.locator('.react-flow__edge.animated')
  await expect.poll(() => moving.count()).toBeGreaterThan(0)

  await button(page, 'Pause').click()
  await expect(moving).toHaveCount(0)
  await button(page, 'Resume').click()
  await expect.poll(() => moving.count()).toBeGreaterThan(0)

  await button(page, 'Stop').click()
  await expect(page.getByText('These are the results of your live run')).toBeVisible()
  await expect(moving).toHaveCount(0)
  // The canvas still says how busy each box was.
  await expect(node(page, 'app')).toContainText('busy')
})

test('more traffic overloads the servers, and adding one fixes it', async ({ page }) => {
  await expect(live(page)).toContainText('✓ Every request is meeting its target right now')
  await expect(node(page, 'app')).toContainText('63% busy')

  await page.getByLabel('Traffic').fill('9000')
  await expect(events(page)).toContainText('You changed the traffic to 9,000 requests/s.')
  await expect(live(page)).toContainText('✗ Right now Catalog and Recommendations miss the target')
  await expect(node(page, 'app')).toContainText('overloaded')

  await node(page, 'app').click()
  await inspector(page).getByRole('button', { name: 'Add a server' }).click()
  await expect(events(page)).toContainText('You added a server to App server. It is ready in 180 s.')
  await expect(inspector(page)).toContainText('1 starting.')

  // The new server takes three simulated minutes.
  await page.getByLabel('Speed').selectOption('20')
  await expect(live(page)).toContainText('✓ Every request is meeting its target right now', {
    timeout: 30_000,
  })
  await expect(page.getByRole('complementary')).toContainText('3 of 3 servers running')
})

test('something broken on the way can be fixed, and stopping keeps the results', async ({
  page,
}) => {
  await node(page, 'app').click()
  await inspector(page).getByRole('button', { name: 'Kill a server' }).click()
  await expect(events(page)).toContainText('A server in App server stopped.')
  await expect(page.getByTestId('broken')).toContainText('Killed a server in App server')
  await expect(node(page, 'app')).toContainText('failing requests')

  await page.getByRole('button', { name: 'Fix: Killed a server in App server' }).click()
  await expect(page.getByTestId('broken')).toHaveCount(0)
  await expect(events(page)).toContainText('The stopped server in App server is back.')

  await button(page, 'Stop').click()
  await expect(live(page)).toHaveCount(0)
  await expect(page.getByText('These are the results of your live run')).toBeVisible()
  await expect(events(page)).toContainText('A server in App server stopped.')
  await expect(page.getByTestId('load-results')).toBeVisible()
})

test('a paused run stays put until it is resumed', async ({ page }) => {
  await button(page, 'Pause').click()
  const at = await second(page)

  await button(page, 'Lose zone a').click()
  await expect(live(page)).toContainText('Press Resume to see your change.')
  await expect(page.getByTestId('broken')).toContainText('Zone a is lost')
  await expect(events(page)).toHaveCount(0)
  expect(await second(page)).toBe(at)

  await button(page, 'Resume').click()
  await expect(events(page)).toContainText(`Second ${at + 1}: Zone a failed.`)
})

test('leaving the tab pauses it, and changing the design ends it', async ({ page }) => {
  await tab(page, 'Code')
  await tab(page, 'Load')
  await expect(button(page, 'Resume')).toBeVisible()

  await node(page, 'app').click()
  const instances = page.getByRole('complementary').getByLabel('Instances', { exact: true })
  await instances.fill('4')
  await instances.press('Enter')
  await expect(live(page)).toHaveCount(0)
  await expect(page.getByRole('alert')).toContainText('The live run stopped because the design')
})
