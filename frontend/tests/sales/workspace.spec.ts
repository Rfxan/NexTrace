import { expect, test, type Page } from '@playwright/test'

async function search(page: Page, words: string) {
  await page.goto('/today')
  await page.getByRole('searchbox').or(page.getByRole('textbox', { name: /Search by company/ })).first().fill(words)
  await page.keyboard.press('Enter')
}

// These tests save one thing after another, so they agree each time saving ends the option to undo a file.
test.beforeEach(async ({ page }) => {
  const ask = page.getByRole('dialog', { name: 'Keep the option to undo?' })
  await page.addLocatorHandler(ask, () => ask.getByRole('button', { name: 'Continue and save' }).click())
})

test('a misspelt name opens the brief, with conflicts and unknowns shown', async ({ page }) => {
  await search(page, 'laxmi automation')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Lakshmi Automation Pvt Ltd')
  for (const label of ['Why now', 'Stage', 'Offer', 'Ask', 'Check first']) await expect(page.getByText(label, { exact: true })).toBeVisible()
  await page.getByText('Customer details', { exact: true }).click()
  await expect(page.getByText('Sources disagree', { exact: true }).first()).toBeVisible()
  await page.getByRole('button', { name: /Joined records/ }).click()
  await expect(page.getByText('match confidence').first()).toBeVisible()
})

test('a plain question gives a list', async ({ page }) => {
  await search(page, 'customers in Pune')
  await expect(page).toHaveURL(/\/ask\?q=/)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Pune')
})

test('an order file is checked, imported and matched, and a repeat adds nothing', async ({ page }) => {
  await page.goto('/data/orders')
  await page.getByRole('button', { name: 'Use the sample file' }).click()
  await page.getByRole('button', { name: /^Import \d+ order/ }).click()
  await expect(page.getByText(/orders? added\./)).toBeVisible()
  await expect(page.getByText('Added to a customer').first()).toBeVisible()
  await page.getByRole('button', { name: 'Use the sample file' }).click()
  await expect(page.getByText(/already imported and skipped/)).toBeVisible()
  await expect(page.getByRole('button', { name: /^Import \d+ order/ })).toHaveCount(0)
})

test('a file with mistakes says which lines to fix', async ({ page }) => {
  await page.goto('/data/orders')
  await page.setInputFiles('input[type=file]', { name: 'bad.csv', mimeType: 'text/csv', buffer: Buffer.from('Bill No,Bill Date,Party,Item,Qty\n1,1-9-2026,Someone,Rocket engine,1\n') })
  await expect(page.getByText(/is not in your catalogue/)).toBeVisible()
})

test('an unknown company is said to be unknown, and can be added', async ({ page }) => {
  await search(page, 'Tata Motors')
  await expect(page.getByText(/Nothing in your data matches/)).toBeVisible()
  await page.getByRole('link', { name: 'add it as an enquiry' }).click()
  await expect(page.getByLabel('Company name')).toHaveValue('Tata Motors')
  await search(page, '110001')
  await expect(page.getByText(/No companies on record at PIN 110001 \(Delhi\)/)).toBeVisible()
  await search(page, 'Rakesh Kumar')
  await expect(page.getByRole('link', { name: 'Decide who it is' })).toBeVisible()
})

test('companies group by city, industry and product type, and a group opens with the same numbers', async ({ page, request }) => {
  const { items } = await (await request.get('/api/workspace/visits')).json()
  await page.goto('/visits?by=industry') // an old link still opens the page
  await expect(page).toHaveURL(/\/segments\?by=industry$/)
  for (const [name, param] of [['Industry', 'industry'], ['Product type', 'category'], ['City', 'city']]) {
    await page.getByRole('group', { name: 'Group by' }).getByRole('button', { name }).click()
    await expect(page.locator('.groups .head')).toContainText(name)
    const first = page.locator('.groups li button').first(), group = await first.locator('strong').innerText()
    const [, companies, customers] = /: (\d+) compan\w+, (\d+) customer/.exec((await first.getAttribute('aria-label'))!)!
    const inside = items.filter((c: { cities: string[]; categories: string[]; industry: string }) => param === 'industry' ? c.industry === group : (param === 'city' ? c.cities : c.categories).includes(group))
    expect(Number(companies)).toBe(inside.length)
    await first.click()
    await expect(page.getByRole('heading', { level: 2, name: group })).toBeVisible()
    await expect(page.getByRole('button', { name: `All (${companies})` })).toBeVisible()
    await expect(page.getByRole('button', { name: `Customers (${customers})` })).toBeVisible()
    await page.getByRole('button', { name: /^All (cities|industries|product types)$/ }).click()
  }
})

test('a group can be reordered, narrowed to leads and downloaded', async ({ page, request }) => {
  const { items } = await (await request.get('/api/workspace/leads')).json()
  await page.goto('/segments?pin=56')
  await page.getByLabel('Order by').selectOption('Most recent order')
  const days = await page.locator('.sg-sales small').allInnerTexts()
  const numbers = days.map((d) => d.endsWith('today') ? 0 : d.endsWith('yesterday') ? 1 : Number(/(\d+) days/.exec(d)?.[1] ?? 1e9))
  expect(numbers.length).toBeGreaterThan(1)
  expect(numbers).toEqual([...numbers].sort((a, b) => a - b))
  await page.getByLabel('Order by').selectOption('Who to visit first')
  await expect(page.locator('.companies li .sg-why b').first()).toBeVisible()
  await page.getByRole('button', { name: /^Leads \(/ }).click()
  const lead = page.locator('.companies li').first()
  await expect(lead).toContainText('/100')
  await expect(page.getByRole('button', { name: /^Leads \(/ })).toHaveAttribute('aria-pressed', 'true')
  const name = await lead.locator('strong').innerText()
  await expect(lead).toContainText(`${items.find((l: { name: string }) => l.name === name).score}/100`)
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download list' }).click()])
  expect(file.suggestedFilename()).toBe('nextrace-list.csv')
  await page.getByLabel('City or PIN code').fill('Atlantis')
  await page.getByRole('button', { name: 'Find', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('No city called')
})

test('website visits and public records can be added', async ({ page }) => {
  await page.goto('/data/orders?kind=visits')
  await page.getByRole('button', { name: 'Use the sample file' }).click()
  await page.getByRole('button', { name: 'Import 3 visits' }).click()
  await expect(page.getByText(/buying stage was “Unknown”, now “Ready to buy”/)).toBeVisible()
  await expect(page.getByText(/shared by 2 companies/)).toBeVisible()
  await page.getByRole('button', { name: 'Public records' }).click()
  await page.getByRole('button', { name: 'Use the sample file' }).click()
  await page.getByRole('button', { name: 'Import 3 records' }).click()
  await expect(page.getByText(/new company, buying stage “Planning”/)).toBeVisible()
  await page.getByRole('link', { name: 'Trinetra Agri Drones Pvt Ltd' }).first().click()
  await page.getByText('Customer details', { exact: true }).click()
  await expect(page.getByText(/2 independent sources agree/).first()).toBeVisible()
})

test('an enquiry from a known customer is recognised', async ({ page }) => {
  await page.goto('/today')
  await page.getByRole('link', { name: 'Add enquiry' }).click()
  await page.getByLabel('Company name').fill('LAKSHMI AUTOMATION')
  await page.getByLabel('Phone').fill('+91 55512 30418')
  await page.getByLabel('Email').fill('accounts@lakshmiautomation.example')
  await page.getByRole('button', { name: 'Save and check' }).click()
  await expect(page.getByText('Added to a customer')).toBeVisible()
})

test('a person can correct a wrong join', async ({ page }) => {
  await page.goto('/review')
  const card = page.locator('article', { hasText: 'Is Nandi Machines in the wrong account?' })
  await card.getByRole('button', { name: 'Move it to the other account' }).click()
  await card.getByRole('button',{name:'Confirm decision'}).click()
  await expect(page.getByText(/^Moved from Nandi Machines Pvt Ltd to Nandi Machines, GSTIN 33/)).toBeVisible()
  await expect(card).toHaveCount(0)
})

test('look-alikes with different GSTINs are explained, and many duplicates are settled at once', async ({ page, request }) => {
  await page.goto('/review')
  await expect(page.locator('.ws-apart tbody tr').first()).toContainText('Kaveri')
  const words = ['Aravinda', 'Bhagirathi', 'Chandrahas', 'Dharmapala', 'Gangotri', 'Harishchandra', 'Jagadamba']
  const product = (await (await request.get('/api/workspace/products')).json()).items[0].name
  const lines = words.flatMap((w, n) => [`D-${n}a,26-12-2026,${w} Castings,98220000${10 + n},"${n + 1} Mill Road, Coimbatore",641021,${product},1`, `D-${n}b,26-12-2026,${w}a Castings Pvt Ltd,98330000${10 + n},"${n + 40} Lake View, Coimbatore",641021,${product},1`])
  const sent = await request.post('/api/workspace/orders/import', { headers: { 'x-nextrace-import': '1' }, data: { text: `Order no,Date,Customer,Phone,Address,PIN,Product,Qty\n${lines.join('\n')}` } })
  expect(sent.ok()).toBeTruthy()
  await page.reload()
  await page.getByLabel('Find in this list').fill('castings')
  await page.getByRole('checkbox', { name: 'Select these 7' }).check()
  await page.getByRole('button', { name: 'Different, keep 7 separate' }).click()
  await expect(page.getByText('7 pairs stay separate. NexTrace will not ask again.')).toBeVisible()
  await expect(page.locator('.ws-duplicates')).toHaveCount(0)
})

test('losing a source is shown and can be undone', async ({ page }) => {
  await page.goto('/data')
  await page.getByRole('button', { name: 'Mark not reachable' }).first().click()
  await expect(page.getByText(/is now marked not reachable\. \d+ companies were updated/)).toBeVisible({ timeout: 25_000 })
  await page.getByRole('button', { name: 'Mark working' }).first().click()
  await expect(page.getByText(/is now working/)).toBeVisible({ timeout: 25_000 })
})

test('a person is found and deleted', async ({ page }) => {
  await search(page, 'laxmi automation')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Lakshmi Automation Pvt Ltd')
  const email = (await page.locator('.ws-contact a[href^="mailto:"]').innerText()).trim()
  await page.goto('/data/people')
  await page.getByLabel(/^Full name, email, phone/).fill(email)
  await page.getByRole('button', { name: 'Find', exact: true }).click()
  await page.getByRole('button', { name: "Delete this person's data" }).click()
  await page.getByRole('button', { name: 'Yes, delete for good' }).click()
  await expect(page.getByText(/^Deleted\./)).toBeVisible()
  await page.getByLabel(/^Full name, email, phone/).fill(email)
  await page.getByRole('button', { name: 'Find', exact: true }).click()
  await expect(page.getByText(/No person is held/)).toBeVisible()
})

test('a lead moves to the next stage and stays there', async ({ page }) => {
  await page.goto('/prospects')
  const rows = page.locator('.ld-table tbody tr')
  await page.getByLabel('Pipeline stage').selectOption('new')
  const name = await rows.first().locator('.ld-name').innerText()
  await rows.first().getByLabel(/Stage for/).selectOption('contacted')
  await expect(rows.filter({ hasText: name })).toHaveCount(0)
  await page.reload()
  await page.getByLabel('Pipeline stage').selectOption('contacted')
  await expect(rows.filter({ hasText: name })).toHaveCount(1)
  await expect(rows.filter({ hasText: name }).getByLabel(/Stage for/)).toHaveValue('contacted')
})

test('on a phone the pitch fits one screen and no page scrolls sideways', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await search(page, 'laxmi automation')
  const last = page.locator('.ws-contact')
  await expect(last).toBeVisible()
  expect((await last.boundingBox())!.y).toBeLessThan(760)
  for (const path of ['/', '/business', '/today', '/customers', '/prospects', '/prospects?compare=top', '/how', '/how?part=matching', '/how?part=leads', '/segments', '/segments?city=Pune', '/review', '/enquiry', '/data', '/data/orders', '/data/accuracy', '/data/people']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0)
  }
})

test('questions say how they were read, and an empty place lists nobody', async ({ page }) => {
  await search(page, 'customers in Bangalor')
  await expect(page.getByRole('heading', { name: 'Customers in Bengaluru' })).toBeVisible()
  await expect(page.getByText('Read “bangalor” as “Bengaluru”.')).toBeVisible()
  await search(page, 'customers in Mumbai')
  await expect(page.getByText('No companies on record in Mumbai')).toBeVisible()
  await search(page, 'what should I pitch to Lakshmi Automation')
  await expect(page.getByRole('heading', { level: 1, name: /Lakshmi Automation/ })).toBeVisible()
})

test('a connected system sends an order with its own key', async ({ page, playwright }) => {
  await page.goto('/data/orders?kind=connect')
  await page.getByLabel('Name of the system').fill('Web store')
  await page.getByRole('button', { name: 'Make a key' }).click()
  const key = await page.locator('.ws-newkey code').first().innerText()
  expect(key).toMatch(/^nt_/)
  await expect(page.getByText('Nothing sent yet')).toBeVisible()
  const outside = await playwright.request.newContext()
  const { items } = await (await outside.get('http://127.0.0.1:8123/api/workspace/products')).json()
  const row = { order_number: 'WEB-1', order_date: '2026-12-26', customer_name: 'M/s Laxmi Automation', phone: '+91 55512 30418', pin_code: '560058',
    address: '12, 3rd Main Road, Peenya, Bangalore', items: [{ product: items[0].name, quantity: 2 }] }
  const send = (token: string) => outside.post('http://127.0.0.1:8123/api/connect/orders', { headers: { authorization: `Bearer ${token}` }, data: { rows: [row] } })
  expect((await send('nt_guess')).status()).toBe(401)
  expect(await (await send(key)).json()).toMatchObject({ added: 1, customers_matched: 1 })
  expect(await (await send(key)).json()).toMatchObject({ added: 0, already_known: 1 })
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/key.png`, fullPage: true })
  await page.reload()
  await expect(page.getByText('Working', { exact: true })).toBeVisible()
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/connected.png` })
  await page.getByRole('button', { name: 'Disconnect' }).click()
  await page.getByRole('button', { name: 'Yes, stop its key' }).click()
  await expect(page.getByText('No system is connected yet')).toBeVisible()
  expect((await send(key)).status()).toBe(401)
})

test('a product list is read however Excel saved it, and an Excel register becomes orders', async ({ page }) => {
  await page.goto('/data/orders?kind=products')
  const choose = (name: string, buffer: Buffer) => page.locator('input[type=file]').setInputFiles({ name, mimeType: 'text/csv', buffer })
  await choose('prices.xlsx.csv', Buffer.from('PK\x03\x04workbook', 'latin1'))
  await expect(page.getByText(/This workbook is damaged or protected/)).toBeVisible()
  await choose('prices.xls', Buffer.from('\xd0\xcf\x11\xe0old', 'latin1'))
  await expect(page.getByText(/This is an older Excel file/)).toBeVisible()
  // \xb0 is the degree sign in the older Windows encoding, and is not valid UTF-8.
  await choose('prices.csv', Buffer.from('Item Name,Item Code,Group,Rate\nBevel gear 90\xb0,BG-90,Gears,"1,250.00/Nos"\nNo rate,NR-1,Gears,ask\n', 'latin1'))
  await expect(page.getByRole('heading', { name: 'prices.csv: 1 product ready' })).toBeVisible()
  await expect(page.getByText("Price 'ask' is not readable")).toBeVisible()
  await page.getByRole('button', { name: 'Import 1 product' }).click()
  await expect(page.getByText('1 product added and 0 updated')).toBeVisible()
  const { items } = await (await page.request.get('/api/workspace/products')).json()
  expect(items.map((x: { name: string }) => x.name)).toContain('Bevel gear 90°')
  // The same buttons take a workbook: first the price list, then a register exported by Tally.
  const files = '../backend/tests/files/'
  await page.locator('input[type=file]').setInputFiles(files + 'price-list.xlsx')
  await page.getByRole('button', { name: 'Import 2 products' }).click()
  await expect(page.getByText('2 products added and 0 updated')).toBeVisible()
  await page.goto('/data/orders')
  await page.locator('input[type=file]').setInputFiles(files + 'tally-register.xlsx')
  await expect(page.getByRole('heading', { name: 'tally-register.xlsx: 2 orders ready' })).toBeVisible()
  await expect(page.getByText('Only the first sheet, “Sales Register”, was read. Not read: Notes.')).toBeVisible()
  await page.getByRole('button', { name: 'Import 2 orders' }).click()
  await expect(page.getByText('2 orders added. 2 companies')).toBeVisible()
  // It was the wrong file: take it out again, and the same file can go in later.
  const customers = async () => (await (await page.request.get('/api/workspace/customers')).json()).items.length
  const before = await customers()
  await expect(page.getByText('Last file: 2 orders and 2 new companies')).toBeVisible()
  await page.getByRole('button', { name: 'Undo this file' }).click()
  await page.getByRole('button', { name: 'Yes, undo it' }).click()
  await expect(page.getByText('Undone. 2 orders and 2 new companies taken out.')).toBeVisible()
  await expect(page.getByText('2 orders added. 2 companies')).toHaveCount(0)
  expect(await customers()).toBe(before - 2)
})

test('an answer from the customer is saved, and a list can be downloaded', async ({ page }) => {
  await page.goto('/ask?q=customers%20in%20bangalore')
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download list' }).click()])
  expect(file.suggestedFilename()).toMatch(/^[a-z0-9-]+\.csv$/)
  await search(page, 'meru instruments')
  await page.getByText('Customer details', { exact: true }).click()
  const size = page.locator('.ws-known li').filter({ has: page.getByRole('heading', { name: 'Number of people' }) })
  await size.getByRole('button', { name: /Add the answer|Update/ }).click()
  await size.getByRole('textbox').fill('about ninety')
  await size.getByRole('button', { name: 'Save' }).click()
  await expect(size.getByRole('alert')).toContainText('Give a number of people')
  await size.getByRole('textbox').fill('90')
  await size.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Number of people saved as “90”')).toBeVisible()
  await expect(page.getByText(/Told to your sales team/).first()).toBeVisible()
})

test('no page asks another computer for anything, and the browser enforces it', async ({ page }) => {
  const outside: string[] = [], blocked: string[] = []
  page.on('request', (r) => { const { protocol, hostname } = new URL(r.url()); if (protocol.startsWith('http') && hostname !== '127.0.0.1') outside.push(r.url()) })
  page.on('console', (m) => { if (/Content Security Policy|Refused to/.test(m.text())) blocked.push(m.text()) })
  for (const url of ['/', '/business', '/today', '/customers', '/customers/1', '/prospects', '/segments', '/segments?city=Pune', '/ask?q=customers%20in%20pune', '/enquiry', '/review', '/data', '/data/orders', '/data/accuracy', '/data/people',
    '/accounts', '/accounts/1', '/accounts/1?tab=graph', '/territory', '/leads', '/next-need', '/pathfinder', '/trajectory', '/collect']) {
    await page.goto(url)
    await page.waitForLoadState('networkidle')
  }
  expect(outside).toEqual([])
  expect(blocked).toEqual([])
  expect(await page.evaluate(() => document.fonts.check("16px 'Plus Jakarta Sans'", '₹'))).toBe(true)
  const refused = await page.evaluate(() => fetch('https://example.com/').then(() => 'sent', () => 'refused'))
  expect(refused).toBe('refused')
})

test('a customer who trades in their own name can be deleted completely', async ({ page }) => {
  await page.goto('/enquiry')
  const made = await page.request.post('/api/workspace/enquiries', { headers: { 'x-nextrace-import': '1' }, data: { customer_name: 'Devika Ranganathan', phone: '9845066123', address: '3 Temple Street Bengaluru', pin_code: '560003' } })
  expect(made.ok()).toBeTruthy()
  await page.goto('/data/people')
  const box = page.getByRole('textbox', { name: /Full name, email, phone/ })
  await box.fill('98450 66123')
  await page.getByRole('button', { name: 'Find', exact: true }).click()
  await page.getByRole('checkbox', { name: /Devika Ranganathan is this person's own name/ }).check()
  await page.getByRole('button', { name: "Delete this person's data" }).click()
  await page.getByRole('button', { name: 'Yes, delete for good' }).click()
  await expect(page.getByText(/1 customer left every list/)).toBeVisible()
  await box.fill('Devika Ranganathan')
  await page.getByRole('button', { name: 'Find', exact: true }).click()
  await expect(page.getByText(/No person is held under exactly that/)).toBeVisible()
})

test('text can be read against its background in light and dark', async ({ page }) => {
  for (const theme of ['light', 'dark']) {
    await page.addInitScript((name) => localStorage.setItem('nextrace-theme', name), theme)
    for (const url of ['/', '/business', '/today', '/customers', '/review', '/data', '/data/accuracy', '/accounts']) {
      await page.goto(url)
      await page.waitForLoadState('networkidle')
      const faint = await page.evaluate(() => {
        const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
        const rgba = (css: string) => { paint.clearRect(0, 0, 1, 1); paint.fillStyle = css; paint.fillRect(0, 0, 1, 1); return [...paint.getImageData(0, 0, 1, 1).data] }
        const light = (c: number[]) => { const [r, g, b] = c.map((v) => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b }
        const behind = (from: Element | null) => { for (let e = from; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if (c[3] > 250) return c } return [255, 255, 255] }
        return [...document.querySelectorAll('h1, h2, th, td, dt, dd, p')].filter((e) => e.textContent?.trim() && e.getClientRects().length).flatMap((e) => {
          const [x, y] = [light(rgba(getComputedStyle(e).color)), light(behind(e))].sort((a, b) => b - a), ratio = (x + .05) / (y + .05)
          return ratio < 4.4 ? [`${e.tagName} ${e.textContent!.trim().slice(0, 30)} ${ratio.toFixed(1)}`] : []
        })
      })
      expect(faint, `${theme} ${url}`).toEqual([])
    }
  }
})

test('sign-in keeps strangers out and limits what sales can do', async ({ page }) => {
  await page.goto('http://127.0.0.1:8124/today')
  await page.getByLabel('Name').fill('arun')
  const password = page.getByLabel('Password', { exact: true })
  await password.fill('wrong-password')
  await expect(password).toHaveAttribute('type', 'password')
  await page.getByRole('button', { name: 'Show password' }).click()
  await expect(password).toHaveAttribute('type', 'text')
  await expect(password).toHaveValue('wrong-password')
  await page.getByRole('button', { name: 'Hide password' }).click()
  await expect(password).toHaveAttribute('type', 'password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await password.fill('browser-test-2')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Who to call today' })).toBeVisible()
  await page.goto('http://127.0.0.1:8124/data/orders')
  await expect(page.getByText('Only a manager can add orders here.')).toBeVisible()
  await page.getByRole('button', { name: /Sign out/ }).click()
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
})

// Last, because it leaves two companies called Lakshmi.
test('a joined record can be separated from the brief', async ({ page }) => {
  await search(page, 'laxmi automation')
  await page.getByRole('button', { name: /Joined records/ }).click()
  await page.getByRole('button', { name: 'Not theirs?' }).last().click()
  await page.getByRole('button', { name: 'Separate it' }).click()
  await expect(page.getByText(/was separated and now has its own page/)).toBeVisible()
  await page.goto('/review?tab=3')
  await page.getByRole('group',{name:'Filter by decision'}).getByRole('button',{name:/^Split/}).click()
  await expect(page.locator('.jm-outcome')).toHaveText(['Split'])
  await page.locator('.jm-history summary').click()
  await expect(page.getByText('Does not belong to this company')).toBeVisible()
})

test('leads can be compared, and the page says why one is ahead', async ({ page }) => {
  await page.goto('/prospects')
  await expect(page.locator('.ld-name').first()).toBeVisible()
  const names = await page.locator('.ld-name').allInnerTexts()
  await page.getByRole('checkbox', { name: `Compare ${names[0]}` }).check()
  await page.getByRole('checkbox', { name: `Compare ${names[3]}` }).check()
  await page.locator('.ld-tray .primary').click()
  const box = page.getByRole('region', { name: 'Lead comparison' })
  await expect(box.locator('thead')).toContainText(names[0])
  await expect(box.locator('.ld-gap').first()).toContainText(names[3])
  await expect(box.getByRole('columnheader')).toHaveCount(3)
  await page.getByRole('button', { name: 'Back to results' }).click()
  await page.getByRole('button', { name: 'Compare the top 3' }).click()
  await expect(box.getByRole('columnheader')).toHaveCount(4)
})

test('the beginner page explains lead strength by trying it', async ({ page }) => {
  await page.goto('/how?part=leads')
  await expect(page.locator('.ws-result')).toHaveText('Low Priority')
  await page.getByRole('checkbox', { name: /Direct buying intent/ }).check()
  await expect(page.locator('.ws-result')).toHaveText('High Priority')
  for (const name of ['In one minute', 'Matching', 'Next needs', 'New and old records', 'Technology']) {
    await page.getByRole('button', { name, exact: true }).click()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
})

test('the first thing a visitor sees is the picture, with live numbers', async ({ page }) => {
  await page.goto('/')
  const picture = page.getByRole('region', { name: 'How NexTrace works, in one picture' })
  await expect(picture.locator('.flow-hub')).toContainText(/\d+\s*companies\s*from \d+ messy records/)
  await expect(picture).toBeInViewport({ ratio: .5 })
  await picture.getByRole('link', { name: /due to reorder/ }).click()
  await expect(page).toHaveURL(/status=Reorder/)
  await page.goto('/today')
  await expect(page.locator('.ws-calls li')).toHaveCount(5)
  await expect(page.locator('.ws-calls li').first()).toContainText('Call first')
  await page.getByRole('link', { name: /in one picture/ }).click()
  await expect(picture).toBeVisible()
})

test('a customer page shows one thing at a time, and a late reorder as a line', async ({ page }) => {
  await page.goto('/customers/1')
  await expect(page.getByRole('img', { name: /Usually orders every 17 days/ })).toBeVisible()
  for (const [tab, seen] of [['What to sell', 'What they may need next'], ['Orders', 'What they spend on']]) {
    await expect(page.getByRole('heading', { name: seen })).toHaveCount(0)
    await page.getByRole('button', { name: tab, exact: true }).click()
    await expect(page.getByRole('heading', { name: seen })).toBeVisible()
  }
})

test('advanced tools keep filters closed, show one thing per view and list companies in one place', async ({ page }) => {
  await page.goto('/territory')
  const show = page.getByRole('group', { name: 'What to show' })
  await expect(page.getByRole('region', { name: 'India geographic reference map' })).toBeVisible()
  await expect(page.locator('.territory-company')).toHaveCount(0)
  await expect(page.getByLabel('Territory state')).toBeHidden()
  await page.getByRole('button', { name: 'Filters', exact: true }).click()
  await page.getByLabel('Territory state').selectOption({ label: 'Karnataka' })
  await expect(page.locator('.filter-chip')).toHaveText('Karnataka')
  await show.getByRole('button', { name: 'Companies', exact: true }).click()
  await expect(page.locator('.territory-company').first()).toBeVisible()
  await expect(page.locator('.india-map')).toHaveCount(0)
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(page.locator('.filter-chip')).toHaveCount(0)
  for (const path of ['/next-need', '/trajectory']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { name: 'Choose a company' })).toBeVisible()
    await expect(page.locator('.need-company-card, .territory-company')).toHaveCount(0)
  }
})

test('each company tab opens on a picture, with every record one click away', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  for (const [tab, heading] of [['purchases', 'What they spend each month'], ['activity', 'How close to buying'], ['signals', 'Public news about this company'], ['identity', 'Which clues match'], ['opportunities', 'Best products to offer'], ['evidence', 'Where the facts come from'], ['trajectory', 'The story so far']]) {
    await page.goto(`/accounts/1?tab=${tab}`)
    await expect(page.getByRole('heading', { name: heading })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), tab).toBeTruthy()
  }
  await page.goto('/accounts/1?tab=purchases')
  await page.getByRole('button', { name: 'All records' }).click()
  await expect(page.getByRole('heading', { name: 'Order history' })).toBeVisible()
  await expect(page).toHaveURL(/show=records/)
  expect(errors).toEqual([])
})

test('the working shown for a suggestion adds up to its saved score', async ({ page }) => {
  await page.goto('/accounts/1?tab=opportunities')
  const sum = page.locator('.need-sum')
  await expect(sum).toBeVisible()
  const points = await sum.locator('li b').allTextContents()
  expect(points).toHaveLength(5)
  const [added, sure, score] = (await sum.locator('p > span').allTextContents()).map(parseFloat)
  expect(Math.abs(points.reduce((n, p) => n + parseFloat(p), 0) - added)).toBeLessThan(0.3)
  expect(Math.abs(added * sure / 100 - score)).toBeLessThan(0.3)
  const second = page.locator('.pic-picks button').nth(1), name = await second.locator('span').textContent()
  await second.click()
  await expect(page.getByRole('heading', { name: name!, exact: true })).toBeVisible()
})

test('a page that fails says so and keeps the menu', async ({ page }) => {
  // An older server answers without the fields a newer page needs.
  await page.route('**/api/workspace/today*', async (route) => { const { actions, as_of } = await (await route.fetch()).json(); await route.fulfill({ json: { actions, as_of } }) })
  await page.goto('/today')
  await expect(page.getByRole('heading', { name: 'This page could not open' })).toBeVisible()
  await page.getByRole('link', { name: 'Customers', exact: true }).first().click()
  await expect(page.getByRole('heading', { name: 'Customers', level: 1 })).toBeVisible()
})

test('what to sell ranks products from the answer and explains what comes first', async ({ page, request }) => {
  const { items } = await (await request.get('/api/workspace/visits')).json()
  const seen: Record<string, boolean> = {}
  for (const { id } of items) {
    if (seen.override && seen.empty && seen.stock) break
    const brief = await (await request.get(`/api/workspace/customers/${id}`)).json(), { pitch, pitches, ranking } = brief
    const kinds = { override: pitch.offer_basis !== 'ranking' && pitches.length > 0 && !!pitch.offer_note, empty: !pitches.length, stock: pitches.slice(0, 3).some((p: { availability: { available: boolean } }) => p.availability.available === false) }
    if (!Object.entries(kinds).some(([kind, on]) => on && !seen[kind])) continue
    await page.goto(`/customers/${id}?show=sell`)
    await expect(page.getByRole('heading', { name: 'What they may need next' })).toBeVisible()
    expect(await page.locator('[data-product]').allInnerTexts()).toEqual(pitches.slice(0, 3).map((p: { product: string }) => p.product))
    if (kinds.override) await expect(page.locator('.ws-override')).toContainText(pitch.offer_note)
    if (kinds.empty) await expect(page.locator('.nx-sell-empty')).toContainText(ranking.empty_reason)
    if (kinds.stock) await expect(page.locator('.ws-stock').first()).toContainText('Check before you offer it')
    await page.getByRole('button', { name: 'Before you call' }).click()
    await expect(page.locator('.ws-now')).toContainText(pitch.offer ?? ranking.empty_reason)
    if (pitch.offer_note) await expect(page.locator('.ws-offer-note')).toHaveText(pitch.offer_note)
    for (const [kind, on] of Object.entries(kinds)) seen[kind] ||= on
  }
  expect(seen).toEqual({ override: true, empty: true, stock: true })
})

test('a saved quote moves the list, and another open tab notices', async ({ page, context, request }) => {
  type Row = { id: number }; type Pitch = { product: string; product_id: number; rank: number; score: number }
  const products = (await (await request.get('/api/workspace/products')).json()).items as { id: number; name: string }[]
  let found: { id: number; name: string; product: { id: number; name: string } } | undefined
  for (const { id } of (await (await request.get('/api/workspace/customers')).json()).items as Row[]) {
    const brief = await (await request.get(`/api/workspace/customers/${id}`)).json()
    const product = products.find((p) => !brief.pitches.some((x: Pitch) => x.product_id === p.id) && !brief.browsing.some((b: { product: string }) => b.product === p.name))
    if (brief.pitches.length >= 3 && product && brief.records.some((r: { email: string; phone: string }) => r.email && r.phone)) { found = { id, name: brief.company.name, product }; break }
  }
  const { id, name, product } = found!
  const other = await context.newPage(), asked: string[] = []
  await other.clock.install()
  other.on('request', (r) => { if (r.url().endsWith('/api/workspace/version')) asked.push(r.url()) })
  await other.goto('/today')
  await expect(other.getByRole('heading', { name: 'Recent changes' })).toBeVisible()
  await expect(other.locator('.ws-recent li').filter({ hasText: name })).toHaveCount(0)
  await expect.poll(() => asked.length).toBeGreaterThan(0)

  await page.goto(`/customers/${id}?show=sell`)
  await page.getByRole('link', { name: 'Add a quote request' }).click()
  await expect(page.getByLabel('Company name')).not.toHaveValue('')
  await page.getByLabel('Product they asked about').selectOption(String(product.id))
  // A save that fails says so and changes nothing.
  await page.route('**/api/workspace/enquiries', (route) => route.abort(), { times: 1 })
  await page.getByRole('button', { name: 'Save and check' }).click()
  await expect(page.locator('.ws-notice.bad')).toBeVisible()
  await expect(page.getByLabel('Product they asked about')).toHaveValue(String(product.id))
  await page.getByRole('button', { name: 'Save and check' }).click()
  const changed = page.getByRole('region', { name: `What changed for ${name}` })
  await expect(changed).toContainText('Quote request'); await expect(changed).toContainText(product.name); await expect(changed).toContainText('Their browsing: 0.00 to')

  // Hidden pages do not ask. A page that is shown again asks at once, and updates without a reload.
  const hide = (hidden: boolean) => other.evaluate((value) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => value }); document.dispatchEvent(new Event('visibilitychange')) }, hidden)
  await hide(true)
  const quiet = asked.length
  await other.clock.runFor(60_000)
  expect(asked.length).toBe(quiet)
  await expect(other.locator('.ws-recent li').filter({ hasText: name })).toHaveCount(0)
  await hide(false)
  const row = other.locator('.ws-recent li').filter({ hasText: name })
  await expect(row).toContainText(product.name)
  const steady = asked.length
  await other.clock.runFor(31_000)
  await expect.poll(() => asked.length).toBeGreaterThan(steady)
  expect(asked.length - steady).toBeLessThanOrEqual(3)
  await row.getByRole('link').click()
  await expect(other.getByRole('heading', { name: 'What changed last' })).toBeVisible()
  const after = await (await request.get(`/api/workspace/customers/${id}`)).json()
  expect(await other.locator('[data-product]').allInnerTexts()).toEqual(after.pitches.slice(0, 3).map((p: Pitch) => p.product))
  if (after.pitches.length > 3) {
    await other.getByRole('button', { name: /^Show \d+ more$/ }).click()
    await expect(other.locator('[data-product]')).toHaveCount(after.pitches.length)
  }
  const bySpend = await (await request.get(`/api/workspace/customers/${id}?sell_sort=spend`)).json()
  await other.getByLabel('Sort by').selectOption('spend')
  await expect(other.locator('[data-product]').first()).toHaveText(bySpend.pitches[0].product)
})
