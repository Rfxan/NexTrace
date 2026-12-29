import { expect, test } from '@playwright/test'

test('Advanced tools opens a page of boxes, and every box opens its tool', async ({ page }) => {
  await page.goto('/today')
  const menu = page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Advanced tools' })
  await menu.click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Advanced tools')
  const names = ['Account explorer', 'Lead analysis', 'Next needs', 'Pathfinder', 'Account history', 'Read a website']
  await expect(page.locator('.tl-cards a')).toHaveCount(names.length)
  for (const name of names) {
    await page.getByRole('main').getByRole('link', { name, exact: true }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name)
    await expect(menu).toHaveClass(/active/)
    await page.getByRole('main').getByRole('link', { name: 'Advanced tools' }).click()
  }
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})
