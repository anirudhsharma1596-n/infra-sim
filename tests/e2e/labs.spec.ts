import { expect, test, type Page } from '@playwright/test'
import { solution as balancer } from '../../src/labs/balancer/solution.ts'
import { solution as bloom } from '../../src/labs/bloom/solution.ts'
import { solution as cache } from '../../src/labs/cache/solution.ts'
import { solution as dpo } from '../../src/labs/dpo/solution.ts'
import { solution as limiter } from '../../src/labs/limiter/solution.ts'
import { solution as pool } from '../../src/labs/pool/solution.ts'
import { solution as rlhf } from '../../src/labs/rlhf/solution.ts'
import { solution as sft } from '../../src/labs/sft/solution.ts'
import { solution as topK } from '../../src/labs/topk/solution.ts'
import { solution as trie } from '../../src/labs/trie/solution.ts'
import { open } from './open.ts'

const results = (page: Page) => page.getByTestId('lab-results')
const run = (page: Page) => page.getByRole('button', { name: 'Run', exact: true }).click()

/** Every lab after the first, and something its picture shows once code has run. */
const labs: {
  link: string
  entry: string
  solution: string
  shows: (page: Page) => Promise<void>
}[] = [
  {
    link: 'Cache eviction',
    entry: 'createCache',
    solution: cache,
    shows: (page) => expect(page.getByTestId('cache-ratio').last()).toContainText('Yours'),
  },
  {
    link: 'Rate limiter',
    entry: 'createLimiter',
    solution: limiter,
    shows: (page) =>
      expect(page.getByTestId('limiter-row').first()).toContainText('10 of 15 got through'),
  },
  {
    link: 'Load balancing',
    entry: 'pick',
    solution: balancer,
    shows: (page) => expect(page.getByTestId('balancer-row').last()).toContainText('Yours'),
  },
  {
    link: 'Thread pool',
    entry: 'createPool',
    solution: pool,
    shows: (page) => expect(page.getByTestId('thread')).toHaveCount(3),
  },
  {
    link: 'Bloom filter',
    entry: 'createFilter',
    solution: bloom,
    shows: (page) => expect(page.getByTestId('bits-set')).toContainText('bits are set'),
  },
  {
    link: 'Autocomplete',
    entry: 'createTrie',
    solution: trie,
    shows: (page) => expect(page.getByTestId('suggestions')).toContainText('Your code suggests: '),
  },
  {
    link: 'Top K',
    entry: 'createTopK',
    solution: topK,
    shows: (page) => expect(page.getByTestId('top-song').first()).toContainText('plays'),
  },
  {
    link: 'SFT',
    entry: 'sftStep',
    solution: sft,
    shows: (page) => expect(page.getByTestId('chance')).toHaveCount(4),
  },
  {
    link: 'DPO',
    entry: 'dpoStep',
    solution: dpo,
    shows: (page) => expect(page.getByTestId('chance')).toHaveCount(4),
  },
  {
    link: 'RLHF',
    entry: 'rlhfStep',
    solution: rlhf,
    shows: (page) => expect(page.getByTestId('chance')).toHaveCount(4),
  },
]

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

for (const lab of labs) {
  test(`${lab.link}: the starter fails, and a working answer passes`, async ({ page }) => {
    await open(page, lab.link)
    const editor = page.getByRole('textbox', { name: `Code for ${lab.entry}` })
    await expect(editor).toBeVisible()

    await run(page)
    await expect(results(page)).toContainText('tests pass')
    await expect(results(page)).toContainText('✗ Fails')

    await editor.fill(lab.solution)
    await run(page)
    await expect(results(page)).not.toContainText('✗ Fails')
    await expect(results(page)).toContainText(/(\d+) of \1 tests pass/)
    await lab.shows(page)
  })
}

test('training can be looked through step by step', async ({ page }) => {
  await open(page, 'SFT')
  await page.getByRole('textbox', { name: 'Code for sftStep' }).fill(sft)
  await run(page)
  const chance = page.getByTestId('chance').nth(1)
  await expect(chance).toBeVisible()
  const after = await chance.innerText()

  await page.getByRole('slider').fill('0')

  await expect(page.getByText('After step 0')).toBeVisible()
  await expect(chance).not.toHaveText(after)
})

test('each lab keeps its own code', async ({ page }) => {
  await open(page, 'Bloom filter')
  await page.getByRole('textbox', { name: 'Code for createFilter' }).fill('// bloom attempt')
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await open(page, 'Top K')
  await expect(page.getByRole('textbox', { name: 'Code for createTopK' })).toContainText(
    'function createTopK',
  )

  await page.reload()
  await open(page, 'Bloom filter')

  await expect(page.getByRole('textbox', { name: 'Code for createFilter' })).toHaveText(
    '// bloom attempt',
  )
})
