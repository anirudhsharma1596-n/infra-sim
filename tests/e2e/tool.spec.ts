import { expect, test, type Page } from '@playwright/test'
import { open } from './open.ts'

const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`)
const details = (page: Page) => page.getByRole('complementary')
const tool = (page: Page) => details(page).getByRole('region', { name: 'Tool' })
const code = (page: Page) => page.getByLabel('Code for agent')
const tab = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()

async function openExample(page: Page) {
  await open(page, 'Blank canvas')
  await tab(page, 'Requests')
  await page
    .getByRole('region', { name: 'Requests' })
    .getByRole('button', { name: 'Load example' })
    .click()
  await expect(page.locator('.react-flow__node')).toHaveCount(8)
  await expect(node(page, 'tool')).toBeInViewport()
}

async function name(page: Page, id: string, label: string, value: string) {
  await node(page, id).click()
  const field = tool(page).getByLabel(label, { exact: true })
  await field.fill(value)
  await field.press('Enter')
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

test('a named tool has its own id, which the code follows', async ({ page }) => {
  await openExample(page)
  await name(page, 'tool', 'Name', 'Order lookup')

  await expect(node(page, 'order-lookup')).toContainText('Order lookup')
  await expect(node(page, 'tool')).toHaveCount(0)
  await expect(tool(page).getByLabel('Id in code')).toHaveValue('order-lookup')
  await node(page, 'agent').dblclick()
  await expect(code(page)).toContainText("tools: ['order-lookup']")
  await expect(code(page)).toContainText("role: 'tool'")

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(node(page, 'tool')).toContainText('Tool')
  await expect(code(page)).toContainText("tools: ['tool']")

  await page.getByRole('button', { name: 'Redo' }).click()
  await expect(code(page)).toContainText("tools: ['order-lookup']")

  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await page.reload()
  await expect(node(page, 'order-lookup')).toContainText('Order lookup')
})

test('the model picks a described tool by its words', async ({ page }) => {
  await openExample(page)
  await name(page, 'tool', 'Name', 'Order lookup')
  await tool(page).getByLabel('Description').fill('Looks up an order')
  await tool(page).getByRole('button', { name: 'Add input' }).click()
  const input = tool(page).getByLabel('Input 1 name')
  await input.fill('id')
  await input.press('Enter')

  await details(page).getByText('What the model sees').click()
  const definition = page.getByTestId('tool-definition')
  await expect(definition).toContainText('"name": "order-lookup"')
  await expect(definition).toContainText('"description": "Looks up an order"')
  await expect(definition).toContainText('"id": {')

  await page.getByRole('button', { name: 'Run requests' }).click()
  await expect(page.getByText('2 of 2 passed')).toBeVisible()
  await expect(page.getByTestId('test-ask')).toContainText(
    'ai picked order-lookup (matched “order”).',
  )

  await tool(page).getByLabel('Description').fill('Sends an email')
  await name(page, 'order-lookup', 'Name', 'Mailer')
  await page.getByRole('button', { name: 'Run requests' }).click()
  await expect(page.getByTestId('test-ask')).toContainText('ai used no tool')
})

test('an id that can’t be used is refused, and every option is listed', async ({ page }) => {
  await openExample(page)
  await name(page, 'tool', 'Id in code', 'db')

  await expect(tool(page).getByRole('alert')).toContainText('already has the id db')
  await expect(tool(page).getByLabel('Id in code')).toHaveValue('tool')
  await name(page, 'tool', 'Id in code', 'orders')
  await expect(node(page, 'orders')).toContainText('Tool')

  await details(page).getByText('All tool options').click()
  await expect(details(page)).toContainText('needsApproval works')
  await expect(details(page)).toContainText('isEnabled not yet')
  await expect(details(page)).toContainText('description works')
})

test('a tool whose work takes longer makes the load run slower', async ({ page }) => {
  await openExample(page)
  const p50 = async () => {
    await page.getByRole('button', { name: 'Run load test' }).click()
    await expect(page.getByText('Running…')).toHaveCount(0)
    const text = await page.getByTestId('load-ask').locator('td').first().innerText()
    const value = Number.parseFloat(text.replaceAll(',', ''))
    return text.endsWith('ms') ? value : value * 1000
  }
  await tab(page, 'Load')
  const before = await p50()

  await node(page, 'tool').click()
  const field = details(page)
    .getByRole('region', { name: 'Settings' })
    .getByLabel('Time the work takes (ms)')
  await field.fill('2000')
  await field.press('Enter')
  await page.getByRole('button', { name: 'Traffic and failures' }).click()

  expect(await p50()).toBeGreaterThan(before + 1500)
})
