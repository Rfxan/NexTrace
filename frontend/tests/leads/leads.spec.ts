import { expect, test } from '@playwright/test'
const pin = 'as_of=2026-11-28T00%3A00%3A00Z&supplier_id=677'
test.beforeEach(async ({ page }) => {
  page.on('pageerror', error => { throw error })
  await page.addInitScript(() => sessionStorage.setItem('nextrace-filters', 'open'))
})

test('sidebar activates real supplier catalogue discovery and live summary counts', async ({ page, request }) => {
  await page.goto('/territory?' + pin)
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Advanced tools' }).click()
  await page.getByRole('main').getByRole('link', { name: 'Lead analysis', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Lead analysis')
  await expect(page.getByLabel('Lead supplier')).toHaveValue('677')
  await expect(page.locator('.lead-result').first()).toBeVisible()
  const asOf = new URL(page.url()).searchParams.get('as_of')!
  const response = await request.get(`${process.env.DEMO_ORIGIN ?? 'http://127.0.0.1:8002'}/api/leads/overview?` + new URLSearchParams({ supplier_id: '677', as_of: asOf }))
  expect(response.ok()).toBeTruthy()
  await page.getByRole('button', { name: 'Summary', exact: true }).click()
  await expect(page.locator('.lead-metrics article').first().locator('strong')).toHaveText(String((await response.json()).metrics.relevant_companies))
  await expect(page.getByLabel('Lead products').locator('option')).toHaveCount(13)
  await expect(page.getByText('PLANNED · NOT YET IMPLEMENTED')).toHaveCount(0)
  await page.getByRole('button', { name: 'Companies', exact: true }).click()
  await page.reload(); await expect(page.locator('.lead-result').first()).toBeVisible()
})

test('supplier changes reset incompatible catalogue selections and use actual offerings', async ({ page }) => {
  await page.goto('/leads?' + pin + '&product_ids=1083')
  await expect(page.locator('.lead-result').first()).toBeVisible()
  await page.getByLabel('Lead supplier').selectOption('680')
  await expect(page.getByLabel('Lead products').locator('option')).toHaveCount(12)
  expect(new URL(page.url()).searchParams.getAll('product_ids')).toEqual([])
  await expect(page.getByLabel('Lead products').locator('option[value="1083"]')).toHaveCount(0)
  await expect(page.locator('.lead-result').first()).toBeVisible()
})

test('multiple product and category selections use the catalogue union', async ({ page }) => {
  await page.goto('/leads?' + pin)
  await page.getByLabel('Lead products').selectOption(['97', '1083'])
  await expect(page.locator('.lead-result').first()).toBeVisible()
  expect(new URL(page.url()).searchParams.getAll('product_ids')).toEqual(['97', '1083'])
  await expect(page.locator('.lead-help')).toContainText('2 catalogue products selected')
  await page.getByLabel('Lead categories').selectOption(['Sensors'])
  await expect(page.locator('.lead-result').first()).toBeVisible()
  expect(new URL(page.url()).searchParams.getAll('categories')).toEqual(['Sensors'])
})

test('geographic industry filters and empty searches are truthful', async ({ page }) => {
  await page.goto('/leads?' + pin)
  await page.getByLabel('Lead state', { exact: true }).selectOption('IN-STATE-LGD-33')
  await page.getByLabel('Lead city', { exact: true }).selectOption('IN-CITY-Q1352')
  await page.getByLabel('Lead industry').selectOption('Drones')
  await expect(page.locator('.lead-result').first()).toContainText('Chennai')
  await page.getByLabel('Search discovered companies').fill('no-such-fictional-account')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'No companies match this selection' })).toBeVisible()
  await page.getByRole('button', { name: 'Summary', exact: true }).click()
  await expect(page.locator('.lead-metrics article').first().locator('strong')).toHaveText('0')
})

test('selected lead explains inferred requirements and opens existing scoped evidence', async ({ page }) => {
  await page.goto('/leads?' + pin + '&lead=17')
  const panel = page.getByTestId('lead-inspection')
  await expect(panel.getByRole('heading', { name: 'Fictional Demo Skyloom Drone Systems' })).toBeVisible()
  await expect(panel).toContainText('judged by product type')
  await panel.getByRole('button', { name: 'Evidence', exact: true }).click()
  const evidence = panel.locator('.lead-evidence-list button').first()
  await expect(evidence).toBeVisible(); await evidence.click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByRole('dialog')).toContainText('Account #17')
  await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(evidence).toBeFocused()
})

test('overlapping relationships and insufficient support are clearly distinguished', async ({ page }) => {
  await page.goto('/leads?' + pin + '&lead=65')
  const panel = page.getByTestId('lead-inspection')
  await expect(panel).toContainText('Already a customer')
  await expect(panel).toContainText('Also buys from other suppliers')
  await page.getByLabel('Lead relationship').selectOption('insufficient_evidence')
  await expect(page.getByLabel('Lead population')).toHaveValue('all')
  await expect(page.getByTestId('lead-inspection')).toHaveCount(0)
  await expect(page.locator('.lead-result').first()).toContainText('Not enough evidence')
})

test('pagination sorting and account territory links preserve scope and reference', async ({ page }) => {
  await page.goto('/leads?' + pin)
  await page.getByLabel('Lead sort').selectOption('name')
  await expect(page.locator('.lead-result').first()).toBeVisible()
  const name = await page.locator('.lead-company-name').first().textContent()
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(page.locator('.lead-pagination')).toContainText('Page 2')
  await expect(page.locator('.lead-company-name').first()).not.toHaveText(name!)
  await page.locator('.lead-result').first().getByRole('button', { name: 'See why' }).click()
  await page.getByText('Open this company in another tool').click()
  const nav = page.getByRole('navigation', { name: 'Selected lead workspaces' })
  await expect(nav.getByRole('link', { name: 'Territory map' })).toHaveAttribute('href', /supplier_id=677/)
  await expect(nav.getByRole('link', { name: 'Connections' })).toHaveAttribute('href', /tab=graph/)
  await nav.getByRole('link', { name: 'Account history' }).click()
  await expect(page).toHaveURL(/tab=trajectory/)
  expect(Date.parse(new URL(page.url()).searchParams.get('as_of')!)).toBe(Date.parse('2026-11-28T00:00:00Z'))
})

test('historical reference changes remove future observations and selected detail', async ({ page }) => {
  await page.goto('/leads?' + pin + '&lead=17')
  await expect(page.getByTestId('lead-inspection')).toBeVisible()
  await page.getByLabel('Lead reference UTC').fill('2020-01-01T00:00')
  await page.getByRole('button', { name: 'Use this date', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'No companies match this selection' })).toBeVisible()
  await expect(page.getByTestId('lead-inspection')).toHaveCount(0)
})

test('rapid supplier changes cannot display a late prior response', async ({ page, request }) => {
  await page.route('**/api/leads/overview?*', async route => {
    const response = await route.fetch()
    if (new URL(route.request().url()).searchParams.get('supplier_id') === '677') await new Promise(resolve => setTimeout(resolve, 900))
    try { await route.fulfill({ response }) } catch { /* superseded request was aborted */ }
  })
  await page.goto('/leads?' + pin)
  await page.getByLabel('Lead supplier').selectOption('680')
  await page.getByLabel('Lead supplier').selectOption('693')
  await expect(page.locator('.lead-result').first()).toBeVisible()
  await page.waitForTimeout(1000)
  const response = await request.get(`${process.env.DEMO_ORIGIN ?? 'http://127.0.0.1:8002'}/api/leads/overview?as_of=2026-11-28T00:00:00Z&supplier_id=693`)
  await page.getByRole('button', { name: 'Summary', exact: true }).click()
  await expect(page.locator('.lead-metrics article').first().locator('strong')).toHaveText(String((await response.json()).metrics.relevant_companies))
  await expect(page.getByLabel('Lead supplier')).toHaveValue('693')
})

test('request failures retry with real data and supplier changes dismiss old evidence', async ({ page }) => {
  let fail = true
  await page.route('**/api/leads?*', async route => {
    if (fail) { fail = false; await route.fulfill({ status: 503, json: { detail: 'Temporarily unavailable' } }) }
    else await route.continue()
  })
  await page.goto('/leads?' + pin)
  await expect(page.getByRole('alert')).toContainText('Temporarily unavailable')
  await page.getByRole('button', { name: /try again/i }).click()
  await expect(page.locator('.lead-result').first()).toBeVisible()
  await page.goto('/leads?' + pin + '&lead=17')
  await page.getByTestId('lead-inspection').getByRole('button', { name: 'Evidence', exact: true }).click()
  await page.getByTestId('lead-inspection').locator('.lead-evidence-list button').first().click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByLabel('Lead supplier').selectOption('680')
  await expect(page.getByTestId('lead-inspection')).toHaveCount(0)
})

test('mobile discovery and selected inspection fit the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/leads?' + pin + '&lead=17')
  await expect(page.getByTestId('lead-inspection')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('signal counts open matching companies and product drilldown keeps the selected signal', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.removeItem('nextrace-filters'))
  await page.goto('/leads?' + pin)
  const activity = page.getByRole('button', { name: /Website activity/ })
  const count = await activity.locator('b').innerText()
  await activity.click()
  await expect(activity).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.lead-results-heading h2')).toContainText(count + ' companies')
  const first = page.locator('.la-company').first()
  await first.locator('summary').click()
  const product = first.locator('.la-product').first()
  const name = (await product.innerText()).split('\n')[0]
  await product.click()
  await expect(page.locator('.cat-choice[aria-pressed=true]')).toHaveAccessibleName(name)
  await expect(activity).toHaveAttribute('aria-pressed', 'true')
  await page.getByText('Show matches', { exact: true }).click()
  await expect(activity).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('.lead-results-panel')).toBeInViewport()
})

test('catalogue cards search, combine products and reset on a demo supplier change', async ({ page }) => {
  await page.goto('/leads')
  await expect(page.getByLabel('Lead supplier')).toHaveValue('677')
  const search = page.getByLabel('Search catalogue')
  await search.fill('sensor')
  const cards = page.locator('.cat-choice:not(.cat-all)')
  await cards.first().click()
  await cards.nth(1).click()
  await expect(page.locator('.cat-choice[aria-pressed=true]')).toHaveCount(2)
  expect(new URL(page.url()).searchParams.getAll('product_ids')).toHaveLength(2)
  await page.reload()
  await expect(page.locator('.cat-choice[aria-pressed=true]')).toHaveCount(2)
  await page.getByLabel('Lead supplier').selectOption('680')
  await expect(page.locator('.cat-all')).toHaveAttribute('aria-pressed', 'true')
  await expect(cards).toHaveCount(12)
})

test('business catalogue uses the workspace supplier even with a different supplier in the link', async ({ page }) => {
  await page.route('**/api/workspace/info', route => route.fulfill({ json: {
    supplier: 'Business', supplier_id: '680', sample_data: false, as_of: '2026-11-28T00:00:00Z',
  } }))
  await page.goto('/leads?' + pin + '&product_ids=1083')
  await expect(page.locator('.cat-all')).toContainText('12 in catalogue')
  await expect(page.getByLabel('Lead supplier')).toHaveCount(0)
  await expect(page).toHaveURL(/supplier_id=680/)
  expect(new URL(page.url()).searchParams.has('product_ids')).toBe(false)
  await expect(page.locator('.lead-result').first()).toBeVisible()
})
