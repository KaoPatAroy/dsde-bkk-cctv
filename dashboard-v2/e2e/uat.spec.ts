// UAT journeys: what a visitor actually does on each page. Data = the committed dashboard/public/data;
// snapshot videos (snaps/) are optional, so those checks accept the hourly-photo fallback.
import { expect, test, type Page } from '@playwright/test'

async function open(page: Page, hash: string) {
  await page.goto(`/#${hash}`)
  await expect(page.locator('.fit-page, .page, main').first()).toBeVisible()
}

test('Overview loads and the top navigation reaches every section', async ({ page }) => {
  await open(page, '/')
  for (const [name, path] of [['Trust', '/trust'], ['Validation', '/validation'], ['Atlas', '/atlas'], ['Pipeline', '/pipeline']] as const) {
    await page.getByRole('link', { name, exact: true }).first().click()
    await expect(page).toHaveURL(new RegExp(`#${path}`))
    await expect(page.locator('h1').first()).toBeVisible()
  }
})

test('Camera page: a heatmap cell opens that hour of the day with its 10-minute strip', async ({ page }) => {
  await open(page, '/trust/x/395')
  await expect(page.locator('h1')).toContainText('CAM-395')
  const cell = page.locator('.heat-grid .heat-cells').nth(3).locator('.heat-cell').nth(10)
  await cell.click()
  await expect(page).toHaveURL(/395\/2026-08-28\?hour=16/)
  await expect(page.locator('.slot-strip')).toBeVisible()
  await expect(page.locator('.slot-hour.is-highlight')).toHaveCount(1)
  // Photos: every snapshot when the videos are built, else the hourly photos.
  await expect(page.getByText(/Every snapshot|Hourly photos/).first()).toBeVisible()
})

test('Day page: picking slots moves the snapshot; an unusable slot shows the warning', async ({ page }) => {
  await open(page, '/trust/x/395/2026-08-28')
  const viewer = page.locator('.snap-viewer')
  const hasSnaps = await viewer.waitFor({ state: 'visible', timeout: 12_000 }).then(() => true, () => false)
  test.skip(!hasSnaps, 'snapshot videos not built in this checkout (CI): the hourly photos are shown instead')
  await page.locator('.slot-strip .slot-cell.cat-ok').nth(5).click()
  const firstTime = await page.locator('.snap-clock').textContent()
  await page.getByRole('button', { name: 'Next slot' }).click()
  await expect(page.locator('.snap-clock')).not.toHaveText(firstTime ?? '')
  await page.locator('.slot-strip .slot-cell.cat-frozen').first().click()
  await expect(page.locator('.snap-alert-bar')).toContainText('Not usable')
  await expect(page.locator('.snap-alert')).toContainText('Not used for counting')
  // Arrow keys in the strip move the picked slot too.
  const before = await page.locator('.snap-clock').textContent()
  await page.locator('.slot-strip').focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.snap-clock')).not.toHaveText(before ?? '')
})

test('Camera page: traffic counts nearby name both sources and their distance', async ({ page }) => {
  await open(page, '/trust/x/32')
  const panel = page.locator('.panel', { has: page.locator('.tc-list') })
  await expect(panel).toContainText('OTP sensor 2022')
  await expect(panel).toContainText('BMA count 2026')
  await expect(panel).toContainText('Neither is the photo week')
  await expect(panel.locator('.tc-bar')).toBeVisible()
  await expect(page.locator('.gmaps-link').first()).toHaveAttribute('href', /google\.com\/maps\/search\/\?api=1&query=13\.\d+,100\.\d+/)
})

test('Atlas: a row opens its reasons under it, and closes on a second click', async ({ page }) => {
  await open(page, '/atlas?queue=check_camera')
  const row = page.locator('.atlas-row').nth(2)
  await row.click()
  const detail = page.locator('.atlas-row-detail')
  await expect(detail).toBeVisible()
  await expect(detail).toContainText('Open in Trust')
  await expect(detail.locator('.reason-chip').first()).toBeVisible()
  await row.click()
  await expect(detail).toHaveCount(0)
})

test('Atlas: a reason filter narrows the list; list cards switch the queue', async ({ page }) => {
  await open(page, '/atlas?queue=check_camera')
  await expect(page.locator('.atlas-row').first()).toBeVisible()
  const all = await page.locator('.atlas-row').count()
  const chip = page.locator('.filter-chip', { hasText: 'Frozen image' })
  const expected = Number((await chip.locator('.num').textContent())?.trim())
  await chip.click()
  await expect(page).toHaveURL(/reason=frozen/)
  // The chip's own count is the number of rows the filter keeps (fewer than the whole list).
  await expect(page.locator('.atlas-row')).toHaveCount(expected)
  expect(expected).toBeGreaterThan(0)
  expect(expected).toBeLessThan(all)
  await page.locator('.atlas-qcard-open', { hasText: 'Crash records far from any camera' }).click()
  await expect(page).toHaveURL(/queue=data_gap/)
  await expect(page.locator('.atlas-map')).toContainText('Crash record > 500 m from a camera')
})

test('Map: Expand fills the window with a side panel; Esc returns', async ({ page }) => {
  await open(page, '/atlas?queue=check_camera')
  await page.locator('.map-expand').first().click()
  await expect(page.locator('.map-frame.is-expanded')).toBeVisible()
  await expect(page.locator('.map-side')).toBeVisible()
  await page.locator('.map-side-search input').fill('CAM-395')
  await expect(page.locator('.map-side-row')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(page.locator('.map-frame.is-expanded')).toHaveCount(0)
})

test('Pipeline: a box opens its details without a sideways scrollbar', async ({ page }) => {
  await open(page, '/pipeline')
  await page.locator('#pipe-src_bma_counts').click()
  await expect(page).toHaveURL(/pipeline\/src_bma_counts/)
  await expect(page.locator('#pipe-detail')).toContainText('BMA traffic counts 2026')
  await page.waitForTimeout(700)
  const overflow = await page.locator('.pipe-wrap').evaluate((el) => el.scrollWidth > el.clientWidth + 1)
  expect(overflow).toBe(false)
})

test('Validation: the answer leads, and tabs switch the view', async ({ page }) => {
  await open(page, '/validation')
  await expect(page.getByText(/0 of 6/).first()).toBeVisible()
  await page.getByRole('link', { name: /By vehicle type/ }).first().click()
  await expect(page).toHaveURL(/view=classes/)
})

test('Crash map: show only our 100 cameras, then open one in Trust from the map panel', async ({ page }) => {
  await open(page, '/atlas?queue=data_gap')
  const bma = page.locator('.map-group-chip', { hasText: 'Other BMA cameras' })
  await bma.click()
  await expect(bma).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('.map-group-chip', { hasText: 'Our 100 cameras' })).toHaveAttribute('aria-pressed', 'true')
  await page.locator('.map-expand').first().click()
  await expect(page.locator('.map-side-group', { hasText: 'Our 100 cameras' })).toBeVisible()
  await expect(page.locator('.map-side-group', { hasText: 'Other BMA cameras' })).toHaveCount(0)
  await page.locator('.map-side-search input').fill('CAM-915')
  await page.locator('.map-side-row', { hasText: 'CAM-915' }).click()
  await expect(page).toHaveURL(/#\/trust\/.+\/915/)
  await expect(page.locator('h1')).toContainText('CAM-915')
})
