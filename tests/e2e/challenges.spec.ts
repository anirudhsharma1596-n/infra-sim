import { expect, test, type Page } from '@playwright/test'
import { open } from './open.ts'

const nodes = (page: Page) => page.locator('.react-flow__node')
const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`)
const details = (page: Page) => page.getByRole('complementary')
const settings = (page: Page) => details(page).getByRole('region', { name: 'Settings' })
const results = (page: Page) => page.getByTestId('load-results')
const tab = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
const add = (page: Page, name: string) => page.getByRole('button', { name: `Add ${name}` }).click()

async function runLoad(page: Page) {
  await page.getByRole('button', { name: 'Run load test' }).click()
  await expect(page.getByText('Running…')).toHaveCount(0)
}

/** A worked answer, imported and approved, with its tests run. */
async function openAnswer(page: Page, file: string, boxes: number) {
  await page.getByLabel('Project file to import').setInputFiles(`examples/${file}`)
  await expect(nodes(page)).toHaveCount(boxes)
  await page.getByRole('button', { name: 'Dismiss message' }).click()
  await page.getByRole('button', { name: 'Run tests' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Run it' }).click()
}

async function connect(page: Page, from: string, to: string) {
  await node(page, from).click()
  await page.getByLabel('Connect to').selectOption(to)
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
}

async function set(page: Page, id: string, label: string, value: string) {
  await node(page, id).click()
  const field = settings(page).getByLabel(label)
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
  await expect(nodes(page)).toHaveCount(1)
})

test.afterEach(() => expect(problems).toEqual([]))

test('the URL shortener’s answer passes its tests and meets its targets', async ({ page }) => {
  await open(page, 'URL shortener')
  await expect(details(page)).toContainText('Build a link shortener')

  await openAnswer(page, 'url-shortener-solution.json', 6)
  await expect(page.getByText('5 of 5 passed')).toBeVisible()

  await tab(page, 'Load')
  await runLoad(page)
  await expect(page.getByText('✓ Meets every target')).toBeVisible()
})

test('orders are charged after the answer, and pile up when too few are handled', async ({
  page,
}) => {
  await open(page, 'Online shop')
  // Wait for the shop's canvas: a file chosen while the screens change is lost.
  await expect(details(page)).toContainText('Build an online shop')

  await openAnswer(page, 'shop-solution.json', 9)
  await expect(page.getByText('8 of 8 passed')).toBeVisible()

  await tab(page, 'Load')
  await runLoad(page)
  await expect(page.getByText('✓ Meets every target')).toBeVisible()
  await expect(page.getByTestId('queues')).toContainText('All were handled')

  await set(page, 'queue', 'Messages handled at once', '20')
  await runLoad(page)

  // Users are no slower; it is the work behind the queue that falls behind.
  await expect(
    page.getByText('Every request meets its target, but work is piling up in queue'),
  ).toBeVisible()
  await expect(page.getByTestId('queues')).toContainText('were left at the end')
  await expect(results(page)).toContainText('Messages pile up in Queue')
  await expect(page.getByTestId('events')).toContainText('Messages are piling up in Queue')
  await expect(node(page, 'queue')).toContainText('waiting')
})

test('an order is told to all at once, and a queue with too few hands is too slow', async ({
  page,
}) => {
  await open(page, 'Order placed')
  await expect(details(page)).toContainText('Someone places an order')

  await openAnswer(page, 'order-placed-solution.json', 12)
  await expect(page.getByText('7 of 7 passed')).toBeVisible()

  await tab(page, 'Load')
  await runLoad(page)
  await expect(page.getByText('✓ Meets every target')).toBeVisible()
  // Three queues, each given every order.
  await expect(page.getByTestId('queues').getByRole('listitem')).toHaveCount(3)

  await set(page, 'queue', 'Messages handled at once', '10')
  await runLoad(page)
  await expect(page.getByText('✗ Messages wait over 5 s in queue')).toBeVisible()
})

test('Notifications may tell many, and a server they tell starts with code for messages', async ({
  page,
}) => {
  await open(page, 'Order placed')
  await add(page, 'Notifications')
  await add(page, 'Queue')
  await add(page, 'App server')
  await connect(page, 'topic', 'queue')
  await connect(page, 'topic', 'app')
  await expect(page.locator('.react-flow__edge')).toHaveCount(2)

  await tab(page, 'Code')
  await node(page, 'app').click()

  await expect(page.getByRole('textbox', { name: 'Code for app' })).toContainText(
    'Messages arrive here',
  )
})

test('a server behind a queue starts with code for messages', async ({ page }) => {
  await open(page, 'Online shop')
  await add(page, 'Queue')
  await add(page, 'App server')
  await connect(page, 'queue', 'app')

  await tab(page, 'Code')
  await node(page, 'app').click()

  await expect(page.getByRole('textbox', { name: 'Code for app' })).toContainText(
    'Messages from the queue arrive here',
  )
})

test('each challenge keeps its own design', async ({ page }) => {
  await open(page, 'URL shortener')
  await add(page, 'Cache')
  await expect(nodes(page)).toHaveCount(2)
  await open(page, 'Online shop')
  await expect(nodes(page)).toHaveCount(1)
  await add(page, 'Queue')
  await add(page, 'Payment provider')
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()

  await page.reload()

  await expect(nodes(page)).toHaveCount(3)
  await open(page, 'URL shortener')
  await expect(node(page, 'cache')).toBeVisible()
  await open(page, 'Streaming service')
  await expect(nodes(page)).toHaveCount(1)
})

test('a Cache can evict with the code from the lab', async ({ page }) => {
  await openAnswer(page, 'streaming-solution.json', 10)
  await node(page, 'cache').click()
  await settings(page).getByLabel('Eviction').selectOption('own')
  await expect(details(page).getByRole('button', { name: 'Edit its code' })).toBeVisible()

  await tab(page, 'Load')
  await runLoad(page)

  await expect(results(page)).toContainText('with your eviction code (approximate)')
})

test('tickets are oversold until the checkout takes them in one step', async ({ page }) => {
  await open(page, 'Tickets oversold')
  await expect(details(page)).toContainText('Tickets go on sale')
  await expect(nodes(page)).toHaveCount(4)
  const rush = page.getByTestId('test-rush')

  await page.getByRole('button', { name: 'Run tests' }).click()
  await expect(page.getByText('4 of 7 passed')).toBeVisible()
  await expect(rush).toContainText('20 people were told they have a ticket, but there were only 5.')
  await expect(rush.getByTestId('together')).toContainText(
    'Sent 20 at the same moment: 20 answered 201.',
  )

  await openAnswer(page, 'tickets-oversold-solution.json', 5)
  await expect(page.getByText('7 of 7 passed')).toBeVisible()
  await expect(rush.getByTestId('together')).toContainText('5 answered 201, 15 answered 409.')

  await tab(page, 'Load')
  await runLoad(page)
  await expect(page.getByText('✓ Meets every target')).toBeVisible()
})

test('clicks go through Kafka, and too few partitions fall behind', async ({ page }) => {
  await open(page, 'Track every click')
  await expect(details(page)).toContainText('A site counts what people click')
  await expect(nodes(page)).toHaveCount(4)

  await page.getByRole('button', { name: 'Run tests' }).click()
  await expect(page.getByText('3 of 9 passed')).toBeVisible()

  await openAnswer(page, 'track-every-click-solution.json', 8)
  await expect(page.getByText('9 of 9 passed')).toBeVisible()
  await expect(node(page, 'stream')).toContainText('60 partitions')

  await tab(page, 'Load')
  await runLoad(page)
  await expect(page.getByText('✓ Meets every target')).toBeVisible()
  // Each box that reads the stream keeps its own place in it.
  await expect(page.getByTestId('queues').getByRole('listitem')).toHaveCount(2)

  await set(page, 'stream', 'Partitions', '1')
  await runLoad(page)
  await expect(page.getByText('✗ Messages wait over 5 s in stream')).toBeVisible()
  await expect(page.getByTestId('queues')).toContainText('stream for app2')
  await expect(results(page)).toContainText('App server 2 falls behind on Kafka')
  await expect(node(page, 'stream')).toContainText('falling behind')
})

test('a chat sends each message to the room, up to the WebSocket’s quota', async ({ page }) => {
  await open(page, 'Live chat')
  await expect(details(page)).toContainText('A team chat')
  await expect(nodes(page)).toHaveCount(5)
  // The server sends back to users through the WebSocket, by an arrow of its own.
  await expect(page.locator('.react-flow__edge')).toHaveCount(5)
  await expect(node(page, 'socket')).toContainText('10,000 connected')

  await page.getByRole('button', { name: 'Run tests' }).click()
  await expect(page.getByText('1 of 8 passed')).toBeVisible()

  await openAnswer(page, 'live-chat-solution.json', 5)
  await expect(page.getByText('8 of 8 passed')).toBeVisible()

  await tab(page, 'Load')
  await runLoad(page)
  await expect(page.getByText('✓ Meets every target')).toBeVisible()
  await expect(node(page, 'socket')).toContainText('38% busy')

  // A smaller quota than the chat needs: messages are turned away.
  await set(page, 'socket', 'Messages a second allowed', '1000')
  await runLoad(page)
  await expect(results(page)).toContainText('Send a message')
  await expect(node(page, 'socket')).toContainText('overloaded')
})

test('a payment whose answer is lost charges some customers twice', async ({ page }) => {
  await open(page, 'Online shop')
  await expect(details(page)).toContainText('Build an online shop')
  await openAnswer(page, 'shop-solution.json', 9)
  await expect(page.getByText('8 of 8 passed')).toBeVisible()
  await expect(page.getByTestId('test-order').getByTestId('charges')).toContainText('paid')

  await tab(page, 'Load')
  await runLoad(page)
  await expect(page.getByTestId('payments')).toContainText('none charged twice')

  await set(page, 'pay', 'Answers lost (%)', '100')
  await tab(page, 'Tests')
  await page.getByRole('button', { name: 'Run tests' }).click()
  await expect(page.getByTestId('test-order').getByTestId('charges')).toContainText(
    'the answer was lost',
  )
  await expect(page.getByText('so the tests may come out differently')).toBeVisible()

  await set(page, 'pay', 'Answers lost (%)', '20')
  await tab(page, 'Load')
  await runLoad(page)
  await expect(
    page.getByText(/Every request meets its target, but [\d,]+ customers were charged twice/),
  ).toBeVisible()
})

test('the checkout charges twice until each order has a key of its own', async ({ page }) => {
  await open(page, 'Charged twice')
  await expect(details(page)).toContainText('customers say they have paid twice')
  await expect(nodes(page)).toHaveCount(5)
  const lost = page.getByTestId('test-lost')

  await page.getByRole('button', { name: 'Run tests' }).click()
  await expect(page.getByText('4 of 7 passed')).toBeVisible()
  await expect(lost).toContainText('The customer was charged 2 times for one order.')
  await expect(lost.getByTestId('charges')).toContainText('charged again')

  await tab(page, 'Load')
  await runLoad(page)
  await expect(
    page.getByText(/✗ Every request meets its target, but [\d,]+ customers were charged twice/),
  ).toBeVisible()
  // The company failing now and then is shown as a warning, not a fault of yours.
  await expect(node(page, 'pay')).toContainText(/▲ failing \d+\/s/)

  await openAnswer(page, 'charged-twice-solution.json', 6)
  await expect(page.getByText('7 of 7 passed')).toBeVisible()
  await expect(lost.getByTestId('charges')).toContainText('same key, nothing new taken')

  await tab(page, 'Load')
  await runLoad(page)
  await expect(page.getByText('✓ Meets every target')).toBeVisible()
  await expect(page.getByTestId('payments')).toContainText('none charged twice')

  await page.getByRole('button', { name: 'Check my stars' }).click()
  await expect(details(page).getByRole('heading', { name: '3 of 3 stars' })).toBeVisible()
})
