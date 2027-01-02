// A canvas saved on the DSA screen, put on an infra canvas and called by an app
// server's code.
import { expect, test, type Page } from '@playwright/test'
import { asFile } from './twoServers.ts'

const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`)
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const panelTab = (page: Page, name: string) =>
  page
    .getByRole('complementary', { name: 'Block, tests and saving' })
    .getByRole('button', { name, exact: true })
const saved = (page: Page) => page.getByTestId('component')
const add = (page: Page) => button(page, 'Add DSA component: Two sum')

/** Loads the Two sum example and saves it. */
async function saveTwoSum(page: Page) {
  await page.goto('/#/dsa')
  await page
    .getByRole('combobox', { name: 'Load an example' })
    .selectOption({ label: 'Two sum: code that uses a map' })
  await panelTab(page, 'Save').first().click()
  await expect(button(page, 'Save as component')).toBeDisabled()
  await page.getByLabel('Name of the component').fill('Two sum')
  await button(page, 'Save as component').click()
  await expect(page.getByTestId('saved-note')).toContainText('Saved.')
  await expect(saved(page)).toHaveCount(1)
}

async function goTo(page: Page, name: string) {
  await page.getByRole('link', { name: 'System Sim' }).click()
  await page.getByRole('link', { name, exact: true }).click()
}

async function connect(page: Page, from: string, to: string) {
  await node(page, from).click()
  await page.getByLabel('Connect to').selectOption(to)
  await button(page, 'Connect').click()
}

/** Users, a load balancer, an app server that asks the component, and the component. */
async function wireUp(page: Page) {
  await goTo(page, 'Blank canvas')
  await button(page, 'Add Load balancer').click()
  await button(page, 'Add App server').click()
  await add(page).click()
  await connect(page, 'users', 'lb')
  await connect(page, 'lb', 'app')
  await connect(page, 'app', 'algo')
  await node(page, 'app').dblclick()
  await page
    .getByRole('textbox', { name: 'Code for app' })
    .fill("async function handle(req, send) {\n  return await send('algo', [2, 7, 11, 15])\n}")
}

async function runRequests(page: Page) {
  await page.getByRole('button', { name: 'Requests', exact: true }).click()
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
})

test.afterEach(() => expect(problems).toEqual([]))

test('a saved algorithm is a box that code can call', async ({ page }) => {
  await saveTwoSum(page)
  await wireUp(page)

  await expect(node(page, 'algo')).toContainText('Two sum')
  await expect(node(page, 'algo')).toContainText('your code')
  await runRequests(page)
  await expect(page.getByTestId('test-ask')).toContainText('[2,7]')

  await node(page, 'algo').click()
  const details = page.getByRole('complementary', { name: 'Details' })
  await expect(details).toContainText("send('algo', [2,7,11,15])")
  await button(page, 'See its code').click()
  await expect(page.getByText('map.has(need)')).toBeVisible()

  // The box and the saved component are both still there after a reload.
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await page.reload()
  await expect(node(page, 'algo')).toContainText('Two sum')
  await add(page).dragTo(page.locator('.react-flow__pane'), { targetPosition: { x: 80, y: 80 } })
  await expect(node(page, 'algo2')).toContainText('Two sum')
})

test('a load test counts the steps the algorithm takes', async ({ page }) => {
  await saveTwoSum(page)
  await wireUp(page)
  await node(page, 'algo').click()
  await expect(page.getByLabel('Items in each call, in the load test')).toHaveValue('1000')

  await page.getByRole('button', { name: 'Load', exact: true }).click()
  await page.getByRole('button', { name: 'Run load test' }).click()

  await expect(page.getByTestId('work')).toContainText(/app runs algo: about 3,0\d\d steps/)
  await expect(page.getByTestId('work')).toContainText('on 1,000 items')
})

test('a box keeps its copy until the newer one is taken', async ({ page }) => {
  await saveTwoSum(page)
  await wireUp(page)

  await goTo(page, 'DSA canvas')
  await panelTab(page, 'Block').click()
  await page.getByTestId('block-code').click()
  await page.getByRole('textbox', { name: 'Runs each time a value i arrives' }).fill('return i')
  await panelTab(page, 'Save').first().click()
  await button(page, 'Replace the saved one').click()
  await expect(saved(page)).toHaveCount(1)

  await goTo(page, 'Blank canvas')
  await runRequests(page)
  await expect(page.getByTestId('test-ask')).toContainText('[2,7]')
  await node(page, 'algo').click()
  await expect(page.getByText('A newer version is saved.')).toBeVisible()
  await button(page, 'Use the new version').click()
  await expect(page.getByText('A newer version is saved.')).toBeHidden()
  await runRequests(page)
  await expect(page.getByTestId('test-ask')).toContainText('[2,7,11,15]')

  // Deleting the saved one takes it out of the menu, not off the canvas.
  await goTo(page, 'DSA canvas')
  await panelTab(page, 'Save').first().click()
  await button(page, 'Delete Two sum').click()
  await button(page, 'Really delete Two sum').click()
  await expect(saved(page)).toHaveCount(0)
  await goTo(page, 'Blank canvas')
  await expect(node(page, 'algo')).toContainText('Two sum')
  await expect(page.getByText('None yet. Save one on the DSA canvas.')).toBeVisible()
})

test('an algorithm from a file is code from a file', async ({ page }) => {
  await saveTwoSum(page)
  await wireUp(page)
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  const project = await page.evaluate(
    () =>
      new Promise<unknown>((resolve) => {
        const opened = indexedDB.open('system-sim')
        opened.onsuccess = () => {
          const all = opened.result.transaction('projects').objectStore('projects').getAll()
          all.onsuccess = () =>
            resolve(
              all.result.map((row) => row.project).find((item) => item.scenarioId === 'blank'),
            )
        }
      }),
  )

  await page.getByLabel('Project file to import').setInputFiles(asFile(project))
  await button(page, 'Dismiss message').click()
  await page.getByRole('button', { name: 'Requests', exact: true }).click()
  await page.getByRole('button', { name: 'Run requests' }).click()
  await expect(page.getByText('Run code from a file?')).toBeVisible()
  await button(page, 'Read it first').click()
  await node(page, 'algo').click()
  await button(page, 'See its code').click()
  await expect(page.getByText('map.has(need)')).toBeVisible()
})
