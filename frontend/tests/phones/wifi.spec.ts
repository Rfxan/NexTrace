import { expect, test } from '@playwright/test'

// phone.test is a made-up name for this computer (see the config). Like 192.168.x.x, browsers do not treat it as secure.
test('signing in, searching and importing orders work', async ({ page }) => {
  await page.goto('http://phone.test:8128/today')
  expect(await page.evaluate(() => isSecureContext)).toBe(false)
  await page.getByLabel('Name').fill('meera')
  await page.getByLabel('Password', { exact: true }).fill('browser-test-1')
  await page.getByRole('button', { name: 'Sign in' }).tap()
  await page.getByRole('textbox', { name: /Search by company/ }).or(page.getByRole('searchbox')).first().fill('laxmi automation')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Lakshmi Automation')
  await page.goto('http://phone.test:8128/data/orders')
  await page.getByRole('button', { name: 'Use the sample file' }).tap()
  await page.getByRole('button', { name: /^Import \d+ orders?$/ }).tap()
  await page.locator('.ir-outcome summary').first().tap()
  await expect(page.locator('.ws-outcome li').first()).toBeVisible()
})
