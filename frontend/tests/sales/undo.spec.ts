import { expect, test } from '@playwright/test'

const base = 'http://127.0.0.1:8125', api = `${base}/api/workspace`, headers = { 'x-nextrace-import': '1' }

test('saving something else warns first, and cancelling keeps the undo', async ({ page }) => {
  await page.request.post(`${api}/practice/restart`, { headers })
  const undo = async () => (await (await page.request.get(`${api}/last-import`)).json()).import
  const enquire = async (name: string) => {
    await page.goto(`${base}/enquiry`)
    await page.getByLabel('Company name').fill(name); await page.getByLabel('Phone').fill('9811100097')
    await page.locator('form.ws-form').getByRole('button').click()
  }
  const dialog = page.getByRole('dialog', { name: 'Keep the option to undo?' })
  await enquire('Quiet Harbour Works')
  await expect(page.getByRole('heading', { name: 'What changed?' })).toBeVisible()  // nothing to undo, so nothing is asked
  const sample = await (await page.request.get(`${api}/orders/sample?simple=true`)).text()
  await page.request.post(`${api}/orders/import`, { headers, data: { text: sample } })
  const offered = await undo()
  expect(offered).toBeTruthy()

  await enquire('Second Harbour Works')
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByText('Not saved. You can still undo your last file.')).toBeVisible()
  await expect(page.getByLabel('Company name')).toHaveValue('Second Harbour Works')
  expect(await undo()).toEqual(offered)

  await page.locator('form.ws-form').getByRole('button').click()
  await dialog.getByRole('button', { name: 'Review previous import' }).click()
  await expect(page.getByRole('region', { name: 'Last import' })).toBeVisible()
  expect(await undo()).toEqual(offered)

  await enquire('Second Harbour Works')
  await dialog.getByRole('button', { name: 'Continue and save' }).click()
  await expect(page.getByRole('heading', { name: 'What changed?' })).toBeVisible()
  expect(await undo()).toBeNull()
  await page.request.post(`${api}/practice/restart`, { headers })
})

test('the test on past orders shows the saved report and says when a simple rule did better', async ({ page }) => {
  const report = await (await page.request.get('/api/workspace/evaluation/what-to-sell')).json()
  const { items } = await (await page.request.get('/api/workspace/customers')).json()
  for (const c of items) if ((await (await page.request.get(`/api/workspace/customers/${c.id}`)).json()).pitches.length) { await page.goto(`/customers/${c.id}?show=sell`); break }
  await page.getByText('How we rank these products').click()
  await page.getByRole('button', { name: 'See the test on past orders' }).click()
  const panel = page.getByRole('region', { name: 'Test on past orders' })
  await expect(panel).toContainText('Sample data.')
  for (const [scope, label] of [['overall', 'All purchases'], ['first_time', 'First-time products']] as const) {
    await panel.getByRole('button', { name: label }).click()
    const rates = report.hit_rates['3'], mine = rates.nextrace[scope], best = rates.bestsellers[scope]
    await expect(panel.locator('.ours')).toContainText(`${mine.numerator} of ${mine.denominator}`)
    if (best.value > mine.value) await expect(panel).toContainText('best sellers did better here')
  }
})

test('every main page fits its screen, and Territory keeps its map switch reachable', async ({ page }) => {
  test.setTimeout(90_000)
  for (const width of [1440, 1280, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 820 })
    for (const path of ['/today', '/customers', '/prospects', '/territory', '/review', '/accounts', '/tools', '/data/orders']) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await page.waitForLoadState('networkidle')
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${path} at ${width}`).toBeLessThanOrEqual(width)
      if (path === '/territory') await page.getByRole('navigation', { name: 'Groups or map' }).getByRole('link', { name: 'Map' }).click({ trial: true })
    }
  }
})
