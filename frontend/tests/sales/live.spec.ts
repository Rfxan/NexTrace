import { expect, test, type Page } from '@playwright/test'

const base = 'http://127.0.0.1:8125'
const sides = (page: Page) => page.getByRole('status', { name: 'Before and after' })

/** A customer and a product with no score yet, found in the sample and never named here. */
async function choose(page: Page) {
  const { items: customers } = await (await page.request.get(`${base}/api/workspace/customers`)).json()
  const { items: products } = await (await page.request.get(`${base}/api/workspace/products`)).json()
  for (const c of customers) for (const p of products) {
    const now = await (await page.request.get(`${base}/api/workspace/customers/${c.id}/products/${p.id}`)).json()
    if (now.score === null) return { c, p }
  }
  throw new Error('The sample has no such customer')
}

async function save(page: Page, event: string) {
  await page.getByRole('group', { name: 'What happened' }).getByRole('button', { name: event }).click()
  const form = page.locator('.lv-form')
  await form.evaluate((e) => { (e as HTMLElement).dataset.old = '1' })
  await page.getByRole('button', { name: 'Save and compare' }).click()
  await expect(page.locator('.lv-form:not([data-old])')).toBeVisible()
}

test('a real record moves the score, the same one again does not, and it can be taken back', async ({ page }) => {
  const { c, p } = await choose(page)
  await page.goto(`${base}/live?customer=${c.id}&product=${p.id}`)
  await expect(page.getByRole('region', { name: 'Today' })).toContainText('No score')
  await save(page, 'Quote request')
  await expect(sides(page)).toContainText('First score')
  await save(page, 'Purchase')
  await expect(sides(page)).toContainText('Order DEMO-1')
  const now = await (await page.request.get(`${base}/api/workspace/customers/${c.id}/products/${p.id}`)).json()
  await expect(sides(page).locator('.after')).toContainText(`Number ${now.rank}`)
  await expect(sides(page).locator('.after')).toContainText(now.score.toFixed(2))

  await page.goto(`${base}/today`)
  const recent = page.locator('.ws-recent')
  await expect(recent.getByRole('listitem').first()).toContainText(p.name)
  expect(await recent.getByRole('listitem').count()).toBeLessThanOrEqual(3)
  await recent.getByText('View explanation').first().click()
  await expect(page).toHaveURL(new RegExp(`/customers/${c.id}\\?show=sell&product=${p.id}`))
  await expect(page.locator('.nx-sum-total .all')).toContainText(now.score.toFixed(2))

  await page.goto(`${base}/live?customer=${c.id}&product=${p.id}`)
  await save(page, 'Purchase')
  await expect(sides(page)).toContainText('No change')
  await expect(sides(page)).toContainText('already saved, so it counts once')
  await page.getByRole('button', { name: 'Start again' }).click()
  await expect(page.getByText('Started again')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Today' })).toContainText('No score')
})

test('the four explanations open one at a time from the keyboard', async ({ page }) => {
  const { items } = await (await page.request.get('/api/workspace/customers')).json()
  for (const c of items) if ((await (await page.request.get(`/api/workspace/customers/${c.id}`)).json()).pitches.length > 1) { await page.goto(`/customers/${c.id}?show=sell`); break }
  const tabs = page.locator('.nx-explain-tabs').first().getByRole('button')
  await expect(tabs).toHaveCount(4)
  for (let i = 0; i < 4; i++) {
    await tabs.nth(i).focus(); await page.keyboard.press('Enter')
    await expect(page.locator('.nx-explain-tabs').first().locator('[aria-expanded=true]')).toHaveCount(1)
    await expect(page.locator('.nx-explain-body')).toHaveCount(1)
  }
})

test('the page fits a phone and stays shut in a saved workspace', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${base}/live`)
  await expect(page.getByLabel('Customer')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.goto('/live')
  await expect(page.getByText('Open a practice copy first')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save and compare' })).toHaveCount(0)
})
