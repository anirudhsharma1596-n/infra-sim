import { expect, test, type Page } from '@playwright/test'

const status = (page: Page) => page.getByTestId('dsa-status')
const block = (page: Page, id: string) => page.getByTestId(`block-${id}`)
const chips = (page: Page, id: string) => block(page, id).getByTestId('chip')
const boxes = (page: Page) => page.locator('.react-flow__node')
const wires = (page: Page) => page.locator('.react-flow__edge')
const dot = (page: Page, id: string, end: 'source' | 'target') =>
  block(page, id).locator(`.react-flow__handle.${end}:not(.uses)`)
const usesDot = (page: Page, id: string) => block(page, id).locator('.react-flow__handle.uses')
const tab = (page: Page, name: RegExp) => page.getByRole('button', { name })
const summary = (page: Page) => page.getByTestId('test-summary')
const cases = (page: Page) => page.getByTestId('test-case')
const code = (page: Page) => page.getByRole('textbox', { name: 'Runs each time a value i arrives' })

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const add = (page: Page, label: string) => button(page, `Add ${label}`).click()
const load = (page: Page, label: string) =>
  page.getByRole('combobox', { name: 'Load an example' }).selectOption({ label })

/** Rests the pointer on a word of the code, wherever the editor has put it. */
async function pointAt(page: Page, word: string) {
  const middle = await code(page).evaluate((editor, word) => {
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent!.search(new RegExp(`\\b${word}\\b`))
      if (at < 0) continue
      const range = document.createRange()
      range.setStart(node, at)
      range.setEnd(node, at + word.length)
      const { x, y, width, height } = range.getBoundingClientRect()
      return { x: x + width / 2, y: y + height / 2 }
    }
    throw new Error(`${word} is not in the code`)
  }, word)
  await page.mouse.move(middle.x, middle.y)
}

async function run(page: Page, moves: number) {
  await button(page, 'Run').click()
  await expect(status(page)).toHaveText(`Done in ${moves} moves.`, { timeout: 20_000 })
}

let problems: string[]

test.beforeEach(async ({ page }) => {
  problems = []
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) problems.push(message.text())
  })
  // The travelling dot moves at once, so a run takes seconds.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await page.getByRole('link', { name: 'DSA canvas', exact: true }).click()
  await expect(page.getByText('Blank canvas.')).toBeVisible()
  await button(page, 'Speed 1×').click()
})

test.afterEach(() => expect(problems).toEqual([]))

test('the sum example adds up, counts and lists', async ({ page }) => {
  await load(page, 'Sum: queue, code, map and list')
  await run(page, 20)

  await expect(chips(page, 'code')).toHaveText(['sum = 21'])
  await expect(chips(page, 'map')).toHaveText(['5 : 2', '3 : 1', '8 : 1'])
  await expect(chips(page, 'list')).toHaveText(['5', '3', '5', '8'])
  await expect(chips(page, 'output')).toHaveText(['5', '3', '5', '8'])
  await expect(page.getByTestId('wire-label')).toHaveCount(5)
  await expect(page.getByRole('region', { name: 'What happened' })).toContainText('map.set(5, 2)')
})

test('the graph search and the BST sort give their lists', async ({ page }) => {
  await load(page, 'Graph search with a queue')
  await run(page, 20)
  await expect(chips(page, 'output')).toHaveText(['A', 'B', 'C', 'D', 'E'])

  await load(page, 'Sort with a BST')
  await run(page, 15)
  await expect(block(page, 'bst').getByTestId('tree-node')).toHaveCount(5)
  await expect(chips(page, 'output')).toHaveText(['20', '30', '40', '50', '70'])
})

test('a code block can answer once, at the end', async ({ page }) => {
  await load(page, 'Total: one answer at the end')
  await button(page, 'Run').click()

  await expect(status(page)).toContainText('Done in', { timeout: 20_000 })
  await expect(block(page, 'code')).toContainText('returns 21')
  await expect(chips(page, 'output')).toHaveText(['21'])
})

test('blocks are added from the menu, wired by hand and run', async ({ page }) => {
  await add(page, 'Input')
  await add(page, 'Stack')
  await add(page, 'Output')
  await expect(boxes(page)).toHaveCount(3)

  await dot(page, 'input', 'source').dragTo(dot(page, 'stack', 'target'))
  await dot(page, 'stack', 'source').dragTo(dot(page, 'output', 'target'))
  await expect(wires(page)).toHaveCount(2)

  await block(page, 'input').click()
  await page.getByRole('textbox', { name: 'Values, separated by commas' }).fill('1, 2, 3')
  await run(page, 6)

  await expect(chips(page, 'output')).toHaveText(['3', '2', '1'])
})

test('a block can be dragged from the menu, and a wire removed', async ({ page }) => {
  const pane = page.locator('.react-flow__pane')
  await button(page, 'Add Input').dragTo(pane, { targetPosition: { x: 200, y: 100 } })
  await button(page, 'Add Queue').dragTo(pane, { targetPosition: { x: 200, y: 350 } })
  await expect(boxes(page)).toHaveCount(2)

  await dot(page, 'input', 'source').dragTo(dot(page, 'queue', 'target'))
  // The first block stays where it was dropped.
  const area = (await pane.boundingBox())!
  const first = (await block(page, 'input').boundingBox())!
  expect(Math.round(first.x + first.width / 2 - area.x)).toBe(200)
  // A straight line has no width, so click between its two dots, as a person would.
  const top = (await dot(page, 'input', 'source').boundingBox())!
  const bottom = (await dot(page, 'queue', 'target').boundingBox())!
  await page.mouse.click(top.x + top.width / 2, (top.y + top.height + bottom.y) / 2)
  await button(page, 'Remove wire').click()
  await expect(wires(page)).toHaveCount(0)
  await button(page, 'Undo').click()
  await expect(wires(page)).toHaveCount(1)
})

test('Step moves one value, Reset starts over, and a clear can be undone', async ({ page }) => {
  await load(page, 'Sum: queue, code, map and list')
  await button(page, 'Step').click()

  await expect(chips(page, 'queue')).toHaveText(['5'])
  await expect(page.getByRole('region', { name: 'What happened' })).toContainText('queue.push(5)')

  await button(page, 'Reset').click()
  await expect(chips(page, 'queue')).toHaveCount(0)

  await button(page, 'Clear canvas').click()
  await expect(boxes(page)).toHaveCount(0)
  await button(page, 'Undo').click()
  await expect(boxes(page)).toHaveCount(6)
})

test('wrong code names the block, and an endless loop is stopped', async ({ page }) => {
  await load(page, 'Sum: queue, code, map and list')
  await block(page, 'code').click()

  await code(page).fill('sum = (')
  await button(page, 'Run').click()
  await expect(status(page)).toContainText('Check the code in Code, line')

  await code(page).fill('while (true) {}')
  await button(page, 'Run').click()
  await expect(status(page)).toContainText('Timed out in Code', { timeout: 20_000 })

  await code(page).fill('return i')
  await run(page, 20)
})

test('the canvas is kept after a reload', async ({ page }) => {
  await load(page, 'Total: one answer at the end')
  await block(page, 'input').click()
  await page.getByRole('textbox', { name: 'Values, separated by commas' }).fill('10, 20')
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()

  await page.reload()

  await expect(boxes(page)).toHaveCount(3)
  await expect(wires(page)).toHaveCount(2)
  await expect(chips(page, 'input')).toHaveText(['10', '20'])
})

test('two sum: the code asks the map it uses', async ({ page }) => {
  await load(page, 'Two sum: code that uses a map')
  await expect(page.getByTestId('uses-label')).toHaveText('map')
  await run(page, 6)

  await expect(chips(page, 'output')).toHaveText(['2', '7'])
  await expect(chips(page, 'map')).toHaveText(['2 : true', '11 : true', '15 : true'])
  await expect(page.getByTestId('uses-label')).toContainText('map.set(15, true)')
  await expect(page.getByRole('region', { name: 'What happened' })).toContainText(
    'map.has(2) → true',
  )
})

test('the tests pass or fail, and say what came out', async ({ page }) => {
  await load(page, 'Two sum: code that uses a map')
  await tab(page, /^Tests/).click()
  await button(page, 'Run tests').click()
  await expect(summary(page)).toHaveText('4 of 4 pass')

  await block(page, 'code').click()
  await code(page).fill('return i')
  await tab(page, /^Tests/).click()
  await expect(summary(page)).toBeEmpty()
  await button(page, 'Run tests').click()

  await expect(summary(page)).toHaveText('0 of 4 pass')
  await expect(cases(page).first()).toContainText('Output was: 2, 7, 11, 15')
})

test('a test can be written, is kept, and can be removed', async ({ page }) => {
  await load(page, 'Sum: queue, code, map and list')
  await tab(page, /^Tests/).click()
  await button(page, 'Add a test').click()
  await page.getByRole('textbox', { name: 'Input of test 1' }).fill('4, 9')
  await page.getByRole('textbox', { name: 'Output of test 1' }).fill('4, 9')
  await button(page, 'Run tests').click()
  await expect(summary(page)).toHaveText('1 of 1 pass')
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()

  await page.reload()
  await tab(page, /^Tests/).click()

  await expect(page.getByRole('textbox', { name: 'Input of test 1' })).toHaveValue('4, 9')
  await button(page, 'Remove test 1').click()
  await expect(cases(page)).toHaveCount(0)
})

test('a uses wire is drawn from its dot, or ticked in the panel', async ({ page }) => {
  await add(page, 'Code')
  await add(page, 'Map')
  await usesDot(page, 'code').dragTo(dot(page, 'map', 'target'))
  await expect(wires(page)).toHaveCount(1)
  await expect(page.getByTestId('uses-label')).toHaveText('map')

  await block(page, 'code').click()
  const box = page.getByRole('checkbox', { name: /^Map/ })
  await expect(box).toBeChecked()
  await box.click()
  await expect(wires(page)).toHaveCount(0)
  await box.click()
  await expect(wires(page)).toHaveCount(1)
})

test('the cost is counted, charted and said in a sentence', async ({ page }) => {
  await load(page, 'Two sum: code that uses a map')
  await tab(page, /^Cost/).click()
  await button(page, 'Measure the cost').click()

  const verdict = page.getByTestId('growth')
  const sizes = page.getByTestId('cost-size')
  await expect(verdict).toContainText('in step with the items, like O(n)')
  await expect(sizes).toHaveCount(6)
  await expect(sizes.first()).toContainText('10')
  const line = (name: string) => page.getByRole('region', { name }).locator('.recharts-line-curve')
  await expect(line('Time')).toBeVisible()
  await expect(line('Space')).toBeVisible()
  await expect(page.getByTestId('space-growth')).toContainText('like O(n)')

  // Code that does more for every value it has had grows with the square.
  await block(page, 'code').click()
  await code(page).fill('for (let k = 0; k < i; k++) {}\nreturn i')
  await tab(page, /^Cost/).click()
  await expect(verdict).toBeHidden()
  await button(page, 'Measure the cost').click()
  await expect(verdict).toContainText('like O(n²)')

  // A mistake on the made-up values is said where it happens.
  await button(page, 'Block').click()
  await code(page).fill('missing(i)')
  await tab(page, /^Cost/).click()
  await button(page, 'Measure the cost').click()
  await expect(page.getByRole('alert')).toContainText('Code, line 1: ReferenceError')
})

test('each block says its time and space when pointed at', async ({ page }) => {
  const card = page.getByRole('tooltip')

  // In the menu of blocks.
  await button(page, 'Add Stack').hover()
  await expect(card).toContainText('push(value)O(1)')
  await expect(card).toContainText('SpaceO(n)')
  await page.getByRole('heading', { name: 'System Sim' }).hover()
  await expect(card).toBeHidden()

  // And on a box, from the keyboard too.
  await add(page, 'BST')
  await page.getByRole('button', { name: 'Time and space of BST' }).hover()
  await expect(card).toContainText('O(log n), O(n) worst')
  await expect(card).toContainText('a step for each node passed')
  await page.keyboard.press('Escape')
  await page.getByText('What happened').hover()
  await button(page, 'Add Map').focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(card).toContainText('get(key)O(1)')
  await page.keyboard.press('Escape')
  await expect(card).toBeHidden()
})

test('a word of the code says its time and space when pointed at', async ({ page }) => {
  await load(page, 'Two sum: code that uses a map')
  await block(page, 'code').click()
  const card = page.locator('.cm-explained')
  await pointAt(page, 'has')
  await expect(card).toContainText('map.has(key)')
  await expect(card).toContainText('Time: O(1)')
  await pointAt(page, 'map')
  await expect(card).toContainText('Space: O(n)')

  await code(page).fill('for (const x of [i]) {}\nreturn i')
  await pointAt(page, 'for')
  await expect(card).toContainText('Time: O(n) for n turns')
})
