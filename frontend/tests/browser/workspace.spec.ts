import { expect, test } from '@playwright/test'
import type { APIRequestContext } from '@playwright/test'
import type { CompanyDetail, CompanyList } from '../../src/api/types'

const api = `${process.env.API_ORIGIN ?? 'http://127.0.0.1:8000'}/api`
let javascriptErrors: string[]

async function directory(
  request: APIRequestContext,
  pageSize = 2,
): Promise<CompanyList> {
  const response = await request.get(`${api}/companies?page_size=${pageSize}`)
  expect(response.ok()).toBeTruthy()
  return response.json()
}

test.beforeEach(async ({ page }) => {
  javascriptErrors = []
  page.on('pageerror', (error) => javascriptErrors.push(error.message))
})

test.afterEach(() => {
  expect(javascriptErrors).toEqual([])
})

test('real company search, profile relationships, and directory return', async ({
  page,
  request,
}) => {
  const sample = (await directory(request)).items[0]
  const detail: CompanyDetail = await (
    await request.get(`${api}/companies/${sample.id}`)
  ).json()
  await page.goto('/accounts')
  const input = page.getByRole('searchbox', {
    name: 'Search company directory',
  })
  await input.fill(`  ${sample.legal_name.toUpperCase()}  `)
  await page.getByRole('button', { name: 'Search accounts' }).click()
  await expect(page).toHaveURL(/q=/)
  await page
    .locator('.company-link')
    .filter({ hasText: sample.legal_name })
    .click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    sample.legal_name,
  )
  await page.locator('.account-tabs').getByRole('button', { name: 'Identity', exact: true }).click()
  await page.getByRole('button', { name: 'All records', exact: true }).click()
  await expect(page.locator('#identifiers tbody tr')).toHaveCount(
    detail.identifiers.length,
  )
  await page.locator('.account-tabs').getByRole('button', { name: 'Brief', exact: true }).click()
  await page.getByRole('button', { name: 'Locations', exact: true }).click()
  await expect(page.locator('#locations .related-card')).toHaveCount(
    detail.locations.length,
  )
  await page.getByRole('button', { name: 'Contacts', exact: true }).click()
  await expect(page.locator('#contacts .related-card')).toHaveCount(
    detail.contacts.length,
  )
  if (detail.description) {
    await page.getByRole('button', { name: 'Profile', exact: true }).click()
    await expect(page.locator('.company-description')).toHaveText(
      detail.description,
    )
  }
  await page.getByRole('link', { name: 'Back to all companies' }).click()
  await expect(input).toHaveValue(sample.legal_name.toUpperCase())
})

test('GSTIN, domain and phone search use actual account identifiers', async ({
  page,
  request,
}) => {
  const sample = (await directory(request)).items[0]
  const detail: CompanyDetail = await (
    await request.get(`${api}/companies/${sample.id}`)
  ).json()
  await page.goto('/accounts')
  await expect(
    page.getByText(/Part of a name is enough/),
  ).toBeVisible()
  for (const kind of ['gstin', 'domain', 'phone']) {
    const identifier = detail.identifiers.find((item) => item.kind === kind)
    expect(
      identifier,
      `The existing sample must have a ${kind} identifier`,
    ).toBeTruthy()
    await page
      .getByRole('searchbox', { name: 'Search company directory' })
      .fill(`  ${identifier!.normalized_value}  `)
    await page.getByRole('button', { name: 'Search accounts' }).click()
    await expect(
      page.locator('.company-link').filter({ hasText: sample.legal_name }),
    ).toBeVisible()
  }
})

test('pagination and browser history preserve query and page', async ({
  page,
}) => {
  await page.goto('/accounts?page_size=10')
  await expect(page.getByRole('button', { name: 'Next page' })).toBeEnabled()
  await page.getByRole('button', { name: 'Next page' }).click()
  await expect(page).toHaveURL(/page=2/)
  await expect(page.locator('.pagination-controls')).toContainText('Page 2')
  await page
    .getByRole('searchbox', { name: 'Search company directory' })
    .fill('a')
  await page.getByRole('button', { name: 'Search accounts' }).click()
  await expect(page).toHaveURL(/q=a/)
  await expect(page.locator('.pagination-controls')).toContainText('Page 1')
  await page.goBack()
  await expect(page).toHaveURL(/page=2/)
  await expect(
    page.getByRole('searchbox', { name: 'Search company directory' }),
  ).toHaveValue('')
  await expect(page.locator('.pagination-controls')).toContainText('Page 2')
  await page.goForward()
  await expect(
    page.getByRole('searchbox', { name: 'Search company directory' }),
  ).toHaveValue('a')
})

test('empty search, missing profile, invalid parameters and unknown routes have explicit feedback', async ({
  page,
}) => {
  await page.goto('/accounts?q=zzzz-no-such-nextrace-account')
  await expect(
    page.getByRole('heading', { name: 'No matching accounts' }),
  ).toBeVisible()
  await page.goto('/accounts/9223372036854775807')
  await expect(page.getByRole('alert')).toContainText('Company not found')
  await page.goto('/accounts/invalid-id')
  await expect(page.getByRole('alert')).toContainText('Invalid company ID')
  await page.goto(`/accounts?q=${'x'.repeat(201)}`)
  await expect(page.getByRole('alert')).toContainText('Unable to load data')
  await page.goto('/missing-view')
  await expect(
    page.getByRole('heading', { name: 'This view doesn’t exist.' }),
  ).toBeVisible()
})

test('implemented Pathfinder supports sidebar navigation, actual supplier catalogue and refresh', async ({ page, request }) => {
  const response = await request.get(`${api}/pathfinder/metadata`)
  expect(response.ok()).toBeTruthy()
  const metadata = await response.json()
  expect(metadata.businesses.length).toBeGreaterThan(0)
  await page.goto('/today')
  await page.locator('summary').filter({ hasText: 'Advanced tools' }).click()
  const link = page.getByRole('navigation', { name: 'Advanced tools' }).getByRole('link', { name: 'Pathfinder', exact: true })
  await link.click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pathfinder')
  await expect(link).toHaveAttribute('aria-current', 'page')
  await page.getByLabel('Pathfinder supplier', { exact: true }).selectOption(metadata.businesses[0].id)
  await expect(page.locator('.pf-business')).toContainText(metadata.businesses[0].name)
  await page.getByRole('button', { name: 'Continue', exact: false }).click()
  await expect(page.getByText(`${metadata.businesses[0].products.length} effective products.`, { exact: false })).toBeVisible()
  await expect(page.getByText('PLANNED · NOT YET IMPLEMENTED')).toHaveCount(0)
  await page.reload()
  await expect(page.getByTestId('pathfinder-builder')).toBeVisible()
})

test('implemented territory and trajectory pages support navigation, refresh and actual account drill-down', async ({
  page,
  request,
}) => {
  const asOf = '2026-11-28T00:00:00Z'
  const pin = new URLSearchParams({ as_of: asOf }).toString()
  const response = await request.get(`${api}/territories/overview?${pin}`)
  expect(response.ok()).toBeTruthy()
  const territory = await response.json()
  const sample = (await directory(request)).items[0]
  for (const [url, name] of [
    ['/territory', 'Territory & Segments'],
    ['/trajectory', 'Account history'],
  ]) {
    await page.goto('/today')
    await page.locator('summary').filter({ hasText: 'Advanced tools' }).click()
    // The map sits beside the groups it belongs with, not in Advanced tools.
    const map = url === '/territory', link = map ? 'Map' : name
    if (map) await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name, exact: true }).click()
    const nav = page.getByRole('navigation', { name: map ? 'Groups or map' : 'Advanced tools' })
    await nav.getByRole('link', { name: link, exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`${url}(?:\\?|$)`))
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name)
    await expect(nav.getByRole('link', { name: link, exact: true })).toHaveAttribute('aria-current', 'page')
    await expect(page.getByText('PLANNED · NOT YET IMPLEMENTED')).toHaveCount(0)

    // A direct pinned URL and refresh must render real data, not just the title.
    await page.goto(`${url}?${pin}`)
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name)
    await expect(nav.getByRole('link', { name: link, exact: true })).toHaveAttribute('aria-current', 'page')
    if (url === '/territory') {
      await expect(page.locator('.territory-stat').first().locator('strong')).toHaveText(
        territory.metrics.company_count.toLocaleString('en-US'),
      )
      await expect(page.getByLabel('Territory supplier')).toBeHidden()
      await page.getByRole('button', { name: 'Filters', exact: true }).click()
      await expect(page.getByLabel('Territory supplier')).toBeVisible()
      await expect(page.getByRole('group', { name: 'Map intelligence layer' }).getByRole('button')).toHaveCount(4)
      await page.getByRole('group', { name: 'What to show' }).getByRole('button', { name: 'Companies', exact: true }).click()
      await page.getByLabel('Search territory companies').fill(sample.legal_name)
      await page.getByRole('button', { name: 'Search', exact: true }).click()
      await page.locator('.territory-company').getByRole('link', { name: sample.legal_name, exact: true }).click()
      await expect(page).toHaveURL(new RegExp(`/accounts/${sample.id}\\?`))
      expect(Date.parse(new URL(page.url()).searchParams.get('as_of') ?? '')).toBe(Date.parse(territory.as_of))
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(sample.legal_name)
    } else {
      await page.getByLabel('Find trajectory account').fill(sample.legal_name)
      await page.getByRole('button', { name: 'Search accounts', exact: true }).click()
      const account = page.locator('.territory-company').filter({ hasText: sample.legal_name })
      await expect(account).toHaveCount(1)
      await account.getByRole('link', { name: 'Open history', exact: true }).click()
      await expect(page).toHaveURL(new RegExp(`/accounts/${sample.id}\\?`))
      expect(new URL(page.url()).searchParams.get('tab')).toBe('trajectory')
      expect(Date.parse(new URL(page.url()).searchParams.get('as_of') ?? '')).toBe(Date.parse(asOf))
      await expect(page.locator('.trajectory-workspace').getByRole('heading', {
        name: 'Account history', exact: true,
      })).toBeVisible()
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(sample.legal_name)
    }
  }
})

test('a delayed old search cannot replace the current results', async ({
  page,
  request,
}) => {
  const [first, second] = (await directory(request)).items
  let release!: () => void
  let oldRequestSeen = false
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/companies?**', async (route) => {
    if (
      new URL(route.request().url()).searchParams.get('q') === first.legal_name
    ) {
      oldRequestSeen = true
      await held
    }
    await route.continue().catch(() => {}) // The superseded browser request may already be cancelled.
  })
  await page.goto('/accounts')
  const input = page.getByRole('searchbox', {
    name: 'Search company directory',
  })
  await input.fill(first.legal_name)
  await page.getByRole('button', { name: 'Search accounts' }).click()
  await expect.poll(() => oldRequestSeen).toBe(true)
  await input.fill(second.legal_name)
  await page.getByRole('button', { name: 'Search accounts' }).click()
  await expect(
    page.locator('.company-link').filter({ hasText: second.legal_name }),
  ).toBeVisible()
  release()
  await expect(
    page.locator('.company-link').filter({ hasText: first.legal_name }),
  ).toHaveCount(0)
  await expect(input).toHaveValue(second.legal_name)
})

test('mobile keyboard search and profile content remain usable', async ({
  page,
  request,
}) => {
  const sample = (await directory(request)).items[0]
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/accounts')
  await page.getByRole('searchbox', { name: 'Search company directory' }).focus()
  await page.keyboard.type(sample.legal_name)
  await page.keyboard.press('Enter')
  await page
    .locator('.company-link')
    .filter({ hasText: sample.legal_name })
    .click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    sample.legal_name,
  )
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true)
  await page.screenshot({
    path: test.info().outputPath('profile-mobile.png'),
    fullPage: true,
  })
})

test('a lost connection is shown, and clears when it returns', async ({ page }) => {
  await page.clock.install()
  let offline = false
  await page.route('**/api/health', (route) => offline ? route.abort('connectionrefused') : route.continue())
  await page.goto('/accounts')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Account explorer')
  await expect(page.getByText('Not connected')).toHaveCount(0)
  offline = true
  await page.clock.runFor(31_000)
  await expect(page.getByText('Not connected')).toBeVisible()
  offline = false
  await page.clock.runFor(31_000)
  await expect(page.getByText('Not connected')).toHaveCount(0)
})
