// Rain pieces: photo quality tile on Trust, warning card on Exploratory, rain line beside the hour photo.
import { expect, test } from './fixtures'

const RAINY = '/#/trust/x/915/2026-08-31?hour=16'
const DRY = '/#/trust/x/938/2026-08-26?hour=18&slot=1830'

test('Trust city shows the usable-photos-in-rain tile', async ({ page }) => {
  await page.goto('/#/trust')
  const tile = page.locator('.kpi', { hasText: 'Usable photos in rain' })
  await expect(tile).toBeVisible()
  await expect(tile).toContainText('No clear change')
  await expect(tile).toContainText('97 cameras')
  await expect(tile.locator('.tag-ai')).toHaveCount(0)
})

test('Trust city hides the rain tile when an hour window is open', async ({ page }) => {
  await page.goto('/#/trust?day=2026-08-31&hour=16')
  await expect(page.locator('.kpi', { hasText: 'Usable slots' })).toBeVisible()
  await expect(page.locator('.kpi', { hasText: 'Usable photos in rain' })).toHaveCount(0)
})

test('Exploratory rain view: takeaway first, both numbers, no ratio, links inside the card', async ({ page }) => {
  await page.goto('/#/validation/exploratory/rain')
  const card = page.locator('.card', { hasText: "Why we don't report a rain effect" })
  await expect(card).toBeVisible()
  await expect(card).toContainText('−2.2 pp')
  await expect(card).toContainText('−19.6 pp')
  // The takeaway sentence is the first thing under the title, before the figures.
  const takeaway = card.locator('.rain-compare-line')
  await expect(takeaway).toContainText('misses about 20 pp')
  await expect(takeaway).toContainText('A 2 pp change in rain sits inside that error')
  const text = (await takeaway.textContent()) ?? ''
  expect(text).not.toContain('×')
  expect(text.toLowerCase()).not.toContain('rider')
  expect(await takeaway.evaluate((el) => !!(el.compareDocumentPosition(document.querySelector('.rain-compare')!) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true)
  // The old usable-photos card is gone; its number lives on Trust, with the camera-set difference named here.
  await expect(page.getByText('Usable photos in rain hours')).toHaveCount(0)
  await expect(page.getByText('median change in usable photos')).toHaveCount(0)
  await expect(card).toContainText('Photo quality in rain: no clear change (97 cameras, a different set from the 92 here)')
  const example = card.getByRole('link', { name: /CAM-938/ })
  await expect(example).toBeVisible({ timeout: 20_000 })
  await expect(example).toContainText('15:30')
  expect(await example.getAttribute('href')).toBe(`#/trust/${encodeURIComponent('บางกะปิ')}/938/2026-08-29?hour=15&slot=1530`)
  const trust = card.getByRole('link', { name: /^Trust/ })
  await trust.click()
  await expect(page).toHaveURL(/#\/trust$/)
  // The dry-vs-rain chart is still there.
  await page.goto('/#/validation/exploratory/rain')
  await expect(page.getByText('AI motorcycle share, dry vs rain hours')).toBeVisible()
})

test('rainy hour page names the rain and the gauge distance', async ({ page }) => {
  await page.goto(RAINY)
  const line = page.locator('.snap-rain')
  await expect(line).toContainText('13.5 mm', { timeout: 20_000 })
  await expect(line).toContainText('726 m')
  // No live region (it would announce on every slot step), and it reads after the photo-status message.
  expect(await line.getAttribute('aria-live')).toBeNull()
  expect(await line.locator('[aria-live]').count()).toBe(0)
  const after = await page.locator('.snap-note').evaluate((note) => !!(note.compareDocumentPosition(document.querySelector('.snap-rain')!) & Node.DOCUMENT_POSITION_FOLLOWING))
  expect(after).toBe(true)
})

test('dry hour page says there is no rain at the nearest gauge', async ({ page }) => {
  await page.goto(DRY)
  await expect(page.locator('.snap-rain')).toContainText('No rain at the nearest gauge', { timeout: 20_000 })
})

test('rain line keeps the hour page in one screen with the whole photo visible', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(RAINY)
  await expect(page.locator('.snap-rain')).toContainText('13.5 mm', { timeout: 20_000 })
  const fit = await page.evaluate(() => ({ scroll: document.documentElement.scrollHeight, inner: window.innerHeight }))
  expect(fit.scroll).toBeLessThanOrEqual(fit.inner)
  const figure = await page.locator('.snap-figure').boundingBox()
  expect(figure).not.toBeNull()
  expect(figure!.y).toBeGreaterThanOrEqual(0)
  expect(figure!.y + figure!.height).toBeLessThanOrEqual(900)
  // The photo is not clipped by its card.
  const clipped = await page.evaluate(() => {
    const fig = document.querySelector('.snap-figure')!.getBoundingClientRect()
    const card = document.querySelector('.photo-card')!.getBoundingClientRect()
    return fig.bottom > card.bottom + 1 || fig.top < card.top - 1
  })
  expect(clipped).toBe(false)
})

test('rain line says "not available" (with its tip) when the hourly file fails', async ({ page }) => {
  await page.route('**/data/camera_hourly_mix.json', (route) => route.abort())
  await page.goto(RAINY)
  const line = page.locator('.snap-rain')
  await expect(line).toContainText('Rain at the nearest gauge: not available', { timeout: 20_000 })
  await expect(line).toContainText('Gauge 726 m away')
  await expect(line.getByRole('button', { name: 'About this rain reading' })).toBeVisible()
})

test('Trust at 1024: the two tile rows share their outer column edges', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 })
  await page.goto('/#/trust')
  const tiles = page.locator('.kpis.k5 > .kpi')
  await expect(tiles).toHaveCount(5)
  const boxes = await tiles.evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top) } }))
  expect(boxes[3].top).toBeGreaterThan(boxes[0].top)
  expect(boxes[3].left).toBe(boxes[0].left)
  expect(boxes[4].right).toBe(boxes[2].right)
})
