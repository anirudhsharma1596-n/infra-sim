// Retries that hurt, and the circuit breaker that stops them, watched in a live
// run with the payment provider taken down and brought back.
import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { asFile } from './twoServers.ts'

const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`)
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const inspector = (page: Page) => page.getByRole('region', { name: 'Change it now' })
const events = (page: Page) => page.getByTestId('events')
const tries = (page: Page) => page.getByTestId('tries')

/** The worked "Charged twice" answer, with or without a breaker on its way out. */
function checkout(breaker: boolean) {
  const project = JSON.parse(readFileSync('examples/charged-twice-solution.json', 'utf8'))
  if (!breaker) return project
  const app = project.nodes.find((item: { id: string }) => item.id === 'app')
  app.code = app.code.replace("send('pay', charge)", "send('breaker', charge)")
  project.nodes.push({
    id: 'breaker',
    type: 'circuit-breaker',
    x: 880,
    y: 200,
    params: { aws: { openS: 5 }, azure: {} },
  })
  project.edges = project.edges.filter((edge: { to: string }) => edge.to !== 'pay')
  project.edges.push({ from: 'app', to: 'breaker' }, { from: 'breaker', to: 'pay' })
  return project
}

async function startLive(page: Page, project: unknown) {
  await page.getByLabel('Project file to import').setInputFiles(asFile(project))
  await page.getByRole('button', { name: 'Dismiss message' }).click()
  await button(page, 'Load').click()
  await button(page, 'Start live run').click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Run it' }).click()
  await expect(page.getByTestId('live-run')).toBeVisible()
}

async function takeDown(page: Page) {
  await node(page, 'pay').click()
  await inspector(page).getByRole('button', { name: 'Take it down' }).click()
}

let problems: string[]

test.beforeEach(async ({ page }) => {
  problems = []
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) problems.push(message.text())
  })
  await page.goto('/#/payments')
  await expect(page.locator('.react-flow__node')).toHaveCount(5)
})

test.afterEach(() => expect(problems).toEqual([]))

test('without a breaker, a provider that is down gets three times the calls', async ({ page }) => {
  await startLive(page, checkout(false))
  await takeDown(page)

  await expect(node(page, 'pay')).toContainText('down: sent 600/s')
  await expect(tries(page)).toContainText('3.0 tries per call')
})

test('a breaker stops the calls, and lets them through when it is back', async ({ page }) => {
  await startLive(page, checkout(true))
  await expect(node(page, 'breaker')).toContainText(/closed: passing 2\d\d\/s/)

  await takeDown(page)
  await expect(events(page)).toContainText('Circuit breaker opened')
  await expect(node(page, 'breaker')).toContainText('open: refusing 600/s')
  await expect(node(page, 'pay')).toContainText('down: sent 0/s')

  await page.getByRole('button', { name: 'Fix: Payment provider is down' }).click()
  await expect(events(page)).toContainText('Circuit breaker closed', { timeout: 15_000 })
  await expect(node(page, 'breaker')).toContainText(/closed: passing 2\d\d\/s/)
  await expect(node(page, 'pay')).not.toContainText('down')
})
