import { expect, test, type Page } from '@playwright/test'

const nodes = (page: Page) => page.locator('.react-flow__node')
const chat = (page: Page) => page.getByTestId('chat')
const replies = (page: Page) => chat(page).locator('li')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

/** Says something and waits for the answer. */
async function say(page: Page, text: string) {
  const before = await replies(page).count()
  await page.getByLabel('Your message').fill(text)
  await page.getByLabel('Your message').press('Enter')
  await expect(replies(page)).toHaveCount(before + 1)
  await expect(page.getByText('Thinking…')).toHaveCount(0)
}

let problems: string[]

test.beforeEach(async ({ page }) => {
  problems = []
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) problems.push(message.text())
  })
  await page.goto('/')
  await expect(nodes(page)).toHaveCount(1)
  await page.getByRole('link', { name: 'Chatbot forgets', exact: true }).click()
  await expect(nodes(page)).toHaveCount(4)
})

test.afterEach(() => expect(problems).toEqual([]))

test('the chatbot starts by forgetting', async ({ page }) => {
  await say(page, 'My name is Sam.')
  await expect(replies(page).last()).toContainText('Nice to meet you, Sam.')
  await say(page, 'What is my name?')
  await expect(replies(page).last()).toContainText('I don’t know your name')

  await button(page, '▶ Run tests').click()
  await expect(page.getByText('2 of 5 passed')).toBeVisible()

  // Another canvas has no chat.
  await page.getByRole('link', { name: 'URL shortener', exact: true }).click()
  await expect(button(page, 'Chat')).toHaveCount(0)
})

test('with the worked answer it remembers, even after a restart', async ({ page }) => {
  await say(page, 'My name is Sam.')
  await page
    .getByLabel('Project file to import')
    .setInputFiles('examples/chatbot-solution.json')
  await expect(nodes(page)).toHaveCount(6)
  await page.getByRole('button', { name: 'Dismiss message' }).click()
  await expect(page.getByText('Your design changed, so the chat starts again.')).toBeVisible()
  await expect(replies(page)).toHaveCount(0)

  // Code from a file is asked about before it runs.
  await button(page, 'My name is Sam.').click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Run it' }).click()
  await expect(replies(page).last()).toContainText('Nice to meet you, Sam.')

  await button(page, 'Restart server').click()
  await say(page, 'What is my name?')
  await expect(replies(page).last()).toContainText('The app server restarted')
  await expect(replies(page).last()).toContainText('Your name is Sam.')
  await expect(replies(page).last()).toContainText('tokens (estimate)')

  await button(page, '▶ Run tests').click()
  await expect(page.getByText('5 of 5 passed')).toBeVisible()

  await button(page, 'Load').click()
  await button(page, '▶ Run load test').click()
  await expect(page.getByText('✓ Meets every target')).toBeVisible()
  await expect(page.getByTestId('tokens')).toContainText('ai is sent about')
})

test('Python code forgets the same way', async ({ page }) => {
  await page.locator('.react-flow__node[data-id="app"]').click()
  await button(page, 'Code').click()
  await page.getByLabel('Language').selectOption('python')
  await button(page, 'Chat').click()

  await say(page, 'I live in Pune.')
  await expect(replies(page).last()).toContainText('Got it: you live in Pune.')
  await say(page, 'Where do I live?')
  await expect(replies(page).last()).toContainText('I don’t know where you live')
})
