import type { Page } from '@playwright/test'

/** Goes to a challenge or lab from any screen, by way of the Problems page. */
export async function open(page: Page, name: string) {
  await page.getByRole('link', { name: 'System Sim' }).click()
  await page.getByRole('link', { name, exact: true }).click()
}

/** Unfolds the Load tab's settings, which fold away once there are results. */
export const openTraffic = (page: Page) =>
  page.getByRole('button', { name: 'Traffic and failures' }).click()
