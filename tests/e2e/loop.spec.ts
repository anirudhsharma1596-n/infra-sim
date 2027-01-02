import { expect, test, type Page } from '@playwright/test'
import { open } from './open.ts'

const nodes = (page: Page) => page.locator('.react-flow__node')
const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`)
const details = (page: Page) => page.getByRole('complementary')
const steps = (page: Page) => details(page).getByRole('region', { name: 'Steps' })
const requests = (page: Page) => page.getByRole('region', { name: 'Requests' })
const code = (page: Page) => page.getByLabel('Code of loop')
const tab = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()

async function openExample(page: Page) {
  await open(page, 'Blank canvas')
  await tab(page, 'Requests')
  await requests(page).getByRole('button', { name: 'Load loop example' }).click()
  await expect(nodes(page)).toHaveCount(9)
  for (const id of ['users', 'loop', 'db', 'mail']) await expect(node(page, id)).toBeInViewport()
}

/** The number shown beside a box, or nothing when it is in no loop. */
const number = (page: Page, id: string) => node(page, id).locator('span.rounded-full')

/** Picks the loop by its heading, as its middle is covered by its steps. */
const pickLoop = (page: Page) => node(page, 'loop').getByText('Agent Loop').click()

/** Drags a box so that its middle ends up at this point of the screen. */
async function dragTo(page: Page, id: string, to: { x: number; y: number }) {
  const box = (await node(page, id).boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 10 })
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

test('the loop runs its steps by their numbers, and answers', async ({ page }) => {
  await openExample(page)
  await expect(number(page, 'order-lookup')).toHaveText('1')
  await expect(number(page, 'ai')).toHaveText('2')
  await expect(number(page, 'pdf-generator')).toHaveText('3')
  await expect(number(page, 'send-email')).toHaveText('3')

  await page.getByRole('button', { name: 'Run requests' }).click()
  await expect(page.getByText('2 of 2 passed')).toBeVisible()
  await expect(page.getByTestId('test-report')).toContainText(
    'loop → [order-lookup → db get, ai chat, pdf-generator, send-email → mail email]',
  )

  await tab(page, 'Load')
  await page.getByRole('button', { name: 'Run load test' }).click()
  await expect(page.getByText('Running…')).toHaveCount(0)
  await expect(page.getByTestId('load-report')).toContainText('✓ Meets')
})

test('a new number changes the order, and the code with it', async ({ page }) => {
  await openExample(page)
  await pickLoop(page)
  await tab(page, 'Code')
  await expect(code(page)).toContainText("send('pdf-generator', data),")
  await expect(code(page)).toContainText('Promise.all')

  await steps(page).getByLabel('Step of PDF generator').selectOption('4')
  await expect(number(page, 'pdf-generator')).toHaveText('4')
  await expect(code(page)).toContainText('// Step 4')
  await expect(code(page)).not.toContainText('Promise.all')

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(number(page, 'pdf-generator')).toHaveText('3')
  await expect(code(page)).toContainText('Promise.all')
})

test('a box is a step while it is inside the loop', async ({ page }) => {
  await openExample(page)
  // Out: dragged well clear, below the example.
  const pane = (await page.locator('.react-flow__pane').boundingBox())!
  const clear = { x: pane.x + pane.width - 130, y: pane.y + pane.height / 2 }
  await dragTo(page, 'ai', clear)
  await expect(number(page, 'ai')).toHaveCount(0)
  await expect(number(page, 'send-email')).toHaveText('2')

  // Back in: dropped on the loop, it is the last step.
  const loop = (await node(page, 'loop').boundingBox())!
  await dragTo(page, 'ai', { x: loop.x + loop.width / 2, y: loop.y + loop.height - 20 })
  await expect(number(page, 'ai')).toHaveText('3')
})

test('steps can be added and taken out from the panel', async ({ page }) => {
  await open(page, 'Blank canvas')
  await page.getByRole('button', { name: 'Add Agent Loop' }).click()
  await expect(node(page, 'loop')).toContainText('Drag a Tool, an LLM or an Agent here')
  await pickLoop(page)

  await steps(page).getByRole('button', { name: 'Tool', exact: true }).click()
  await pickLoop(page)
  await steps(page).getByRole('button', { name: 'LLM', exact: true }).click()
  await expect(number(page, 'tool')).toHaveText('1')
  await expect(number(page, 'ai')).toHaveText('2')

  await pickLoop(page)
  await steps(page).getByRole('button', { name: 'Take out Tool' }).click()
  await expect(number(page, 'tool')).toHaveCount(0)
  await expect(number(page, 'ai')).toHaveText('1')

  // Deleting the loop leaves its boxes.
  await pickLoop(page)
  await details(page).getByRole('button', { name: 'Delete component' }).click()
  await expect(node(page, 'loop')).toHaveCount(0)
  await expect(node(page, 'ai')).toBeVisible()
  await expect(number(page, 'ai')).toHaveCount(0)
})

async function openDynamic(page: Page) {
  await open(page, 'Blank canvas')
  await tab(page, 'Requests')
  await requests(page).getByRole('button', { name: 'Load dynamic example' }).click()
  await expect(nodes(page)).toHaveCount(8)
  for (const id of ['users', 'loop', 'db']) await expect(node(page, id)).toBeInViewport()
}

const setting = (page: Page, label: string) => details(page).getByLabel(label)

test('where the model picks, the question decides what runs', async ({ page }) => {
  await openDynamic(page)
  await expect(node(page, 'loop')).toContainText('model picks, 5 turns')
  await expect(number(page, 'customer-lookup')).toHaveText('1')
  await expect(number(page, 'ai')).toHaveText('★')
  await expect(number(page, 'order-lookup')).toHaveText('?')
  await expect(number(page, 'stock-check')).toHaveText('?')

  await page.getByRole('button', { name: 'Run requests' }).click()
  await expect(page.getByText('4 of 4 passed')).toBeVisible()
  await expect(page.getByTestId('test-order')).toContainText(
    'ai picked order-lookup (matched “order”).',
  )
  await expect(page.getByTestId('test-order')).not.toContainText('stock-check')
  await expect(page.getByTestId('test-both')).toContainText(
    'then stock-check (matched “stock”).',
  )

  await tab(page, 'Load')
  await page.getByRole('button', { name: 'Run load test' }).click()
  await expect(page.getByText('Running…')).toHaveCount(0)
  await expect(page.getByTestId('load-order')).toContainText('✓ Meets')
  await expect(page.getByTestId('load-both')).toContainText('✓ Meets')
})

test('with too few turns the model never answers', async ({ page }) => {
  await openDynamic(page)
  await pickLoop(page)
  await setting(page, 'Most turns').fill('1')
  await setting(page, 'Most turns').press('Enter')
  await expect(node(page, 'loop')).toContainText('model picks, 1 turn')

  await page.getByRole('button', { name: 'Run requests' }).click()
  await expect(page.getByText('0 of 4 passed')).toBeVisible()
  await expect(page.getByTestId('test-order')).toContainText('No answer after 1 turn')
})

test('the type of loop can be changed, and each keeps its numbers', async ({ page }) => {
  await openDynamic(page)
  await pickLoop(page)
  await setting(page, 'Who picks the next step').selectOption('sequential')
  await expect(node(page, 'loop')).toContainText('in order')
  await expect(number(page, 'ai')).toHaveText('2')
  await expect(number(page, 'stock-check')).toHaveText('1')
  await expect(setting(page, 'Most turns')).toHaveCount(0)
  await page.getByRole('button', { name: 'Run requests' }).click()
  await expect(page.getByText('4 of 4 passed')).toBeVisible()

  await setting(page, 'Who picks the next step').selectOption('dynamic')
  await expect(number(page, 'stock-check')).toHaveText('?')

  // A number on the LLM leaves nothing to pick with.
  await steps(page).getByLabel('Step of LLM').selectOption('2')
  await expect(node(page, 'loop')).toContainText('can’t run')
  await expect(steps(page)).toContainText('needs an LLM without a number')
})

async function openSupervisor(page: Page) {
  await open(page, 'Blank canvas')
  await tab(page, 'Requests')
  await requests(page).getByRole('button', { name: 'Load supervisor example' }).click()
  await expect(nodes(page)).toHaveCount(12)
  for (const id of ['users', 'supervisor', 'db']) await expect(node(page, id)).toBeInViewport()
}

/** Picks a box by its heading, which for a loop is clear of what it holds. */
const pick = (page: Page, id: string, title: string) =>
  node(page, id).getByText(title, { exact: true }).click()

const handoff = (page: Page) => details(page).getByLabel('Answers the user itself (handoff)')

test('a supervisor passes each question to a team, and a handoff ends there', async ({ page }) => {
  await openSupervisor(page)
  await expect(number(page, 'ai')).toHaveText('★')
  await expect(number(page, 'orders-team')).toHaveText('?')
  await expect(number(page, 'refunds-team')).toHaveText('⇒')
  await expect(number(page, 'order-lookup')).toHaveText('?')

  await page.getByRole('button', { name: 'Run requests' }).click()
  await expect(page.getByText('6 of 6 passed')).toBeVisible()
  await expect(page.getByTestId('test-order')).toContainText(
    'ai picked orders-team (matched “order”).',
  )
  await expect(page.getByTestId('test-both')).toContainText(
    'then refunds-team (matched “refund”) and handed over to it.',
  )

  await tab(page, 'Load')
  await page.getByRole('button', { name: 'Run load test' }).click()
  await expect(page.getByText('Running…')).toHaveCount(0)
  for (const name of ['order', 'refund', 'both']) {
    await expect(page.getByTestId(`load-${name}`)).toContainText('✓ Meets')
  }
})

test('without the handoff, the supervisor is asked again', async ({ page }) => {
  await openSupervisor(page)
  const path = page.getByTestId('test-refund').first()
  await page.getByRole('button', { name: 'Run requests' }).click()
  await expect(path).toContainText('ai3 chat]]')

  await pick(page, 'refunds-team', 'Refunds team')
  await expect(handoff(page)).toBeChecked()
  await handoff(page).uncheck()
  await expect(number(page, 'refunds-team')).toHaveText('?')

  await page.getByRole('button', { name: 'Run requests' }).click()
  await expect(page.getByText('6 of 6 passed')).toBeVisible()
  await expect(path).toContainText('ai3 chat], ai chat]')
})

test('a loop can be put inside a loop, named, and dragged out again', async ({ page }) => {
  await open(page, 'Blank canvas')
  await page.getByRole('button', { name: 'Add Agent Loop' }).click()
  await pickLoop(page)
  await steps(page).getByRole('button', { name: 'Loop', exact: true }).click()
  await expect(node(page, 'loop2')).toHaveAttribute('aria-label', /step 1 of loop$/)

  // Its name is its id, and it stays where it was.
  await pick(page, 'loop2', 'Agent Loop 2')
  const naming = details(page).getByRole('region', { name: 'Name and job' })
  await naming.getByLabel('Name').fill('Orders team')
  await naming.getByLabel('Name').press('Enter')
  await expect(node(page, 'orders-team')).toHaveAttribute('aria-label', /step 1 of loop$/)

  const heading = (await node(page, 'orders-team')
    .getByText('Orders team', { exact: true })
    .boundingBox())!
  const pane = (await page.locator('.react-flow__pane').boundingBox())!
  await page.mouse.move(heading.x + heading.width / 2, heading.y + heading.height / 2)
  await page.mouse.down()
  await page.mouse.move(pane.x + pane.width - 160, pane.y + 80, { steps: 10 })
  await page.mouse.up()
  await expect(node(page, 'orders-team')).toHaveAttribute('aria-label', 'Orders team, id orders-team')
})

async function openCritic(page: Page) {
  await open(page, 'Blank canvas')
  await tab(page, 'Requests')
  await requests(page).getByRole('button', { name: 'Load critic example' }).click()
  await expect(nodes(page)).toHaveCount(7)
  for (const id of ['users', 'loop', 'db']) await expect(node(page, id)).toBeInViewport()
}

const check = (page: Page) => details(page).getByRole('region', { name: 'Check' })
const report = (page: Page) => page.getByTestId('test-reply').first()

/** Types a number into a setting of the check, and leaves the box. */
async function setCheck(page: Page, label: string, value: string) {
  const field = check(page).getByLabel(label)
  await field.fill(value)
  await field.press('Enter')
}

test('the check sends the loop round until it passes', async ({ page }) => {
  await openCritic(page)
  await expect(number(page, 'order-lookup')).toHaveText('1')
  await expect(number(page, 'ai')).toHaveText('2')
  await expect(number(page, 'ai2')).toHaveText('✓')
  await expect(node(page, 'loop')).toContainText('in order, up to 3 rounds')

  await page.getByRole('button', { name: 'Run requests' }).click()
  await expect(page.getByText('2 of 2 passed')).toBeVisible()
  await expect(report(page)).toContainText('ai2 said no 2 times, then yes.')
  await expect(report(page)).toContainText(
    'order-lookup → db get, ai chat, ai2 judge, order-lookup → db get, ai chat, ai2 judge',
  )

  await tab(page, 'Load')
  await page.getByRole('button', { name: 'Run load test' }).click()
  await expect(page.getByText('Running…')).toHaveCount(0)
  await expect(page.getByTestId('load-reply')).toContainText('✓ Meets')
})

test('a check that keeps saying no runs out of rounds', async ({ page }) => {
  await openCritic(page)
  await pickLoop(page)
  await setCheck(page, 'Times it says no, as a check', '5')
  await page.getByRole('button', { name: 'Run requests' }).click()
  await expect(page.getByText('0 of 2 passed')).toBeVisible()
  await expect(report(page)).toContainText('ai2 said no 3 times and never passed it.')

  await setCheck(page, 'Most rounds', '6')
  await page.getByRole('button', { name: 'Run requests' }).click()
  await expect(page.getByText('2 of 2 passed')).toBeVisible()
  await expect(report(page)).toContainText('ai2 said no 5 times, then yes.')
})

test('a check can be added, taken away, or given to a tool', async ({ page }) => {
  await openExample(page)
  await pickLoop(page)
  await check(page).getByRole('button', { name: 'LLM as the check' }).click()
  await expect(nodes(page)).toHaveCount(10)
  await expect(number(page, 'ai2')).toHaveText('✓')
  await check(page).getByRole('button', { name: 'Stop checking' }).click()
  await expect(number(page, 'ai2')).toHaveText('4')

  // A new tool made the check starts with code that says yes.
  await steps(page).getByRole('button', { name: 'Tool', exact: true }).click()
  await check(page).getByLabel('Or use a box in the loop').selectOption('tool')
  await expect(number(page, 'tool')).toHaveText('✓')
  await page.getByRole('button', { name: 'Run requests' }).click()
  await expect(page.getByText('2 of 2 passed')).toBeVisible()
  await expect(page.getByTestId('test-report')).toContainText('tool said yes the first time.')

  await pick(page, 'tool', 'Tool')
  await tab(page, 'Code')
  await expect(page.getByLabel('Code for tool')).toContainText('{ pass: true }')
  const inLoop = details(page).getByRole('region', { name: 'Agent Loop' })
  await inLoop.getByLabel('Checks the answer (critic)').uncheck()
  // Back as a step, it is the last one, after the LLM that was 4th.
  await expect(number(page, 'tool')).toHaveText('5')
})

async function openApproval(page: Page) {
  await open(page, 'Blank canvas')
  await tab(page, 'Requests')
  await requests(page).getByRole('button', { name: 'Load approval example' }).click()
  await expect(nodes(page)).toHaveCount(7)
  await expect(node(page, 'refund')).toBeInViewport()
}

const inLoop = (page: Page) => details(page).getByRole('region', { name: 'Agent Loop' })
const refunding = (page: Page) => page.getByTestId('test-refund')

test('a failed step is tried again, and a person is asked before the refund', async ({ page }) => {
  await openApproval(page)
  await expect(node(page, 'order-lookup')).toContainText('set to fail · 3 tries')
  await expect(node(page, 'refund')).toContainText('asks a person')

  await page.getByRole('button', { name: 'Run requests' }).click()
  await expect(page.getByText('2 of 2 passed')).toBeVisible()
  await expect(refunding(page)).toContainText('Answer: 202 {"waitingForApproval":["refund"]}')
  await expect(refunding(page)).toContainText('After the person answered: 200')
  await expect(refunding(page)).toContainText('order-lookup failed 1 time, then worked.')
  await expect(refunding(page)).toContainText('A person was asked before refund ran, and said yes.')

  await tab(page, 'Load')
  await page.getByRole('button', { name: 'Run load test' }).click()
  await expect(page.getByText('Running…')).toHaveCount(0)
  await expect(page.getByTestId('load-refund')).toContainText('✓ Meets')
})

test('with one try the loop stops, and a person can say no', async ({ page }) => {
  await openApproval(page)
  await pick(page, 'order-lookup', 'Order lookup')
  await inLoop(page).getByLabel('Tries while it fails').selectOption('1')
  await page.getByRole('button', { name: 'Run requests' }).click()
  await expect(page.getByText('0 of 2 passed')).toBeVisible()
  await expect(refunding(page)).toContainText('order-lookup failed 1 time.')

  await inLoop(page).getByLabel('Tries while it fails').selectOption('2')
  await pick(page, 'refund', 'Refund')
  await inLoop(page).getByLabel('The person says').selectOption('no')
  await page.getByRole('button', { name: 'Run requests' }).click()
  await expect(page.getByText('2 of 2 passed')).toBeVisible()
  await expect(refunding(page)).toContainText('After the person answered: 403')
  await expect(refunding(page)).toContainText('said no, so it didn’t run.')

  // Where the model picks, it is told, and answers all the same.
  await pickLoop(page)
  await details(page).getByLabel('Who picks the next step').selectOption('dynamic')
  await page.getByRole('button', { name: 'Run requests' }).click()
  await expect(refunding(page)).toContainText('I couldn’t use refund.')
})

test('a tool that takes longer than its time limit is stopped', async ({ page }) => {
  await openApproval(page)
  await pick(page, 'refund', 'Refund')
  await inLoop(page).getByLabel('A person must say yes first').uncheck()
  const box = details(page).getByRole('region', { name: 'Settings' })
  for (const [label, value] of [
    ['Time the work takes (ms)', '5000'],
    ['Time limit (s)', '2'],
  ] as const) {
    await box.getByLabel(label).fill(value)
    await box.getByLabel(label).press('Enter')
  }
  await page.getByRole('button', { name: 'Run requests' }).click()
  await expect(page.getByText('0 of 2 passed')).toBeVisible()
  await expect(refunding(page)).toContainText('refund ran out of time 1 time.')
  await expect(refunding(page)).toContainText('Answer: 504')
})
