import { expect, test } from '@playwright/test'

test('daily checklist advances, persists and reopens a task', async ({ page }) => {
  await page.goto('/today')
  const first = page.locator('.ws-calls li').first()
  const name = await first.getByRole('link').innerText()
  const check = first.getByRole('checkbox')
  await expect(page.locator('.td-focus h2')).toHaveText(name.trim())
  await check.check()
  await expect(page.locator('.td-focus h2')).not.toHaveText(name.trim())
  await page.reload()
  await expect(check).toBeChecked()
  await check.uncheck()
  await expect(page.locator('.td-focus h2')).toHaveText(name.trim())
  await page.getByRole('button', { name: 'Orders', exact: true }).click()
  await expect(page.locator('.td-bars button')).toHaveCount(12)
  await page.locator('.td-bars button').first().click()
  await expect(page.locator('.td-bars button').first()).toHaveAttribute('aria-pressed', 'true')
  for (const width of [1440, 1100, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 840 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
})

test('a saved overdue follow-up appears first and keeps the rep’s note', async ({ page }) => {
  await page.goto('/prospects')
  const lead = page.locator('.ld-name').first()
  const company = await lead.innerText()
  await lead.click()
  const drawer = page.locator('.drawer')
  await drawer.locator('.ld-pipeline summary').click()
  await drawer.getByLabel('Follow-up date').fill('2020-01-01')
  await drawer.getByRole('textbox', { name: 'Note', exact: true }).fill('Confirm dispatch date')
  await drawer.getByText('Save changes').click()
  await expect(drawer.getByRole('status')).toHaveText('Saved')
  await page.goto('/today')
  await expect(page.locator('.td-focus h2')).toHaveText(company)
  await expect(page.locator('.td-focus')).toContainText('Overdue')
  await expect(page.locator('.td-focus')).toContainText('Confirm dispatch date')
  const [text, back] = await page.locator('.td-focus h2').evaluate((h) => [h, h.closest('.td-focus')!].map((e, i) => {
    const c = document.createElement('canvas').getContext('2d')!, s = getComputedStyle(e); c.fillStyle = i ? s.backgroundColor : s.color; c.fillRect(0, 0, 1, 1)
    const [r, g, b] = [...c.getImageData(0, 0, 1, 1).data].map((v) => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
    return .2126 * r + .7152 * g + .0722 * b
  }))
  expect((Math.max(text, back) + .05) / (Math.min(text, back) + .05)).toBeGreaterThan(4.5)
})

test('weekly sales open first and the call list can collapse without losing checks', async ({ page }) => {
  await page.goto('/today')
  const bar = page.locator('.td-bars button')
  await expect(page.getByRole('button', { name: 'Weekly' })).toHaveAttribute('aria-pressed','true')
  await expect(bar).toHaveCount(12)
  await expect(page.locator('.td-trend')).toContainText('Weeks start on Monday')
  const first = page.locator('.ws-calls input').first()
  await first.check()
  const width = (await page.locator('.td-main').boundingBox())!.width
  await page.getByLabel('Collapse call list').click()
  await expect(first).toBeHidden()
  expect((await page.locator('.td-main').boundingBox())!.width).toBeGreaterThan(width)
  for (const [name, size] of [['Daily',7],['Yearly',5],['Monthly',12],['Weekly',12]] as const) {
    await page.getByRole('button', { name, exact: true }).click()
    await expect(bar).toHaveCount(size)
    await expect(bar.last()).toHaveAttribute('aria-pressed','true')
  }
  await page.getByLabel('Expand call list').click()
  await expect(first).toBeChecked()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByLabel('Collapse call list').click()
  await expect(first).toBeHidden()
  await page.locator('.td-jump').click()
  await expect(first).toBeVisible()
})
