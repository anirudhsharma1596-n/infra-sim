import { expect, test, type Page } from '@playwright/test'

const nodes = (page: Page) => page.locator('.react-flow__node')
const findings = (page: Page) => page.getByTestId('findings').locator('li')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const model = 'http://localhost:11434/**'

/** Answers for Ollama, and keeps what it was asked. */
async function standInForGemma(page: Page) {
  const asked: { model: string; messages: { content: string }[] }[] = []
  await page.route(model, (route) => {
    asked.push(route.request().postDataJSON())
    const explanations = [1, 2, 3, 4].map((n) => ({
      finding: n,
      why: `Reason ${n}.`,
      hint: `Idea ${n}.`,
    }))
    return route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: { choices: [{ message: { content: JSON.stringify({ explanations }) } }] },
    })
  })
  return asked
}

let problems: string[]

test.beforeEach(async ({ page }) => {
  problems = []
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('console', (message) => {
    // A request that can't get through is logged by the browser itself.
    const blocked = message.text().includes('Failed to load resource')
    if (['error', 'warning'].includes(message.type()) && !blocked) problems.push(message.text())
  })
  await page.goto('/')
  await expect(nodes(page)).toHaveCount(1)
  await page.getByRole('link', { name: 'Chatbot forgets', exact: true }).click()
  await expect(nodes(page)).toHaveCount(4)
  await button(page, 'Coach').click()
})

test.afterEach(() => expect(problems).toEqual([]))

test('the coach finds what is wrong, and the model explains it', async ({ page }) => {
  const asked = await standInForGemma(page)
  // Some things show without running anything.
  await expect(findings(page)).toHaveCount(1)
  await expect(findings(page).first()).toContainText('app runs in one availability zone')

  await button(page, 'Check my design').click()
  await expect(findings(page)).toHaveCount(4)
  await expect(findings(page).first()).toContainText('Test 2 fails: It remembers your name')
  await expect(button(page, 'Check my design')).toHaveCount(0)
  expect(asked).toEqual([])

  await button(page, 'Explain with Gemma').click()
  await expect(findings(page).first()).toContainText('Reason 1.')
  await expect(findings(page).nth(3)).toContainText('Idea 4.')
  expect(asked[0]!.model).toBe('gemma4:12b')
  expect(asked[0]!.messages[1]!.content).toContain('1. Test 2 fails')

  // A changed design has to be checked again, and the old words go.
  await page.locator('.react-flow__node[data-id="app"]').click()
  await page
    .getByRole('complementary')
    .getByRole('region', { name: 'Settings' })
    .getByLabel('Availability zones')
    .selectOption('2')
  // Selecting a box showed its code.
  await button(page, 'Coach').click()
  await expect(page.getByText('Reason 1.')).toHaveCount(0)
  await expect(button(page, 'Check my design')).toBeVisible()
})

test('without Ollama the findings still show, and it says how to start it', async ({ page }) => {
  await page.route(model, (route) => route.abort())

  await button(page, 'Explain with Gemma').click()

  await expect(page.getByRole('alert')).toContainText('ollama serve')
  await expect(findings(page)).toHaveCount(1)
})

test('code from a file is asked about before the coach runs it', async ({ page }) => {
  await page.getByLabel('Project file to import').setInputFiles('examples/chatbot-solution.json')
  await expect(nodes(page)).toHaveCount(5)
  await page.getByRole('button', { name: 'Dismiss message' }).click()

  await button(page, 'Check my design').click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Run it' }).click()

  // The worked answer has no problems, only a risk.
  await expect(button(page, 'Check my design')).toHaveCount(0)
  await expect(findings(page)).toHaveCount(1)
  await expect(findings(page).first()).toContainText('Could be better')
})
