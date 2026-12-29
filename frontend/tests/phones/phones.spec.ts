import { expect, test } from '@playwright/test'

let errors: string[]
test.beforeEach(({ page }) => { errors = []; page.on('pageerror', (error) => errors.push(error.message)) })
test.afterEach(() => expect(errors).toEqual([]))

test('a rep finds a customer, reads the pitch and can call, by touch', async ({ page }) => {
  await page.goto('/today')
  const box = page.getByRole('searchbox').or(page.getByRole('textbox', { name: /Search by company/ })).first()
  await box.tap()
  await box.fill('laxmi automation')
  await box.press('Enter')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Lakshmi Automation')
  for (const label of ['Why now', 'Stage', 'Offer', 'Ask']) await expect(page.getByText(label, { exact: true }).first()).toBeInViewport()
  await expect(page.locator('a[href^="tel:"]').first()).toBeVisible()
  await page.getByRole('button', { name: 'What we know' }).tap()
  await expect(page.getByText('Industry', { exact: true }).first()).toBeVisible()
})

test('a rep finds companies by PIN, by touch', async ({ page }) => {
  await page.goto('/today')
  await page.getByRole('navigation').getByRole('link', { name: 'Territory & Segments' }).last().tap()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Territory & Segments')
  await page.getByLabel('City or PIN code').fill('411026')
  await page.getByRole('button', { name: 'Find', exact: true }).tap()
  await expect(page.getByText('Surya Test Instruments')).toBeVisible()
  await expect(page.getByText(/PIN on record is 141026/)).toBeVisible()
})

test('every page fits, loads and is easy to touch', async ({ page }) => {
  const small: string[] = []
  for (const path of ['/', '/business', '/today', '/customers', '/prospects', '/prospects?compare=top', '/how', '/how?part=matching', '/how?part=leads', '/segments', '/segments?city=Pune', '/review', '/enquiry', '/ask?q=who+is+ready+to+buy', '/data', '/data/orders', '/data/orders?kind=visits', '/data/orders?kind=records', '/data/accuracy', '/data/people', '/accounts', '/territory', '/leads', '/next-need', '/pathfinder', '/trajectory', '/collect']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
    await page.waitForLoadState('networkidle')
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), path).toBeLessThanOrEqual(0)
    small.push(...await page.evaluate((where) => [...document.querySelectorAll<HTMLElement>('input:not([type=checkbox]):not([type=radio]):not([type=file]), select, textarea')]
      .filter((e) => e.offsetWidth > 1 && parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => `${where} ${e.tagName} ${e.getAttribute('aria-label') ?? e.getAttribute('name') ?? ''} ${getComputedStyle(e).fontSize}`), path))
  }
  // iPhones zoom the whole page in when a field's text is under 16px, and do not zoom back.
  expect(small).toEqual([])
})
