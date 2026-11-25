// Rain pieces: photo quality tile on Trust, warning card on Exploratory, rain line beside the hour photo.
import { expect, test } from './fixtures'

// NO_SNAPS=1 runs the whole file as CI does (snaps/ is git-ignored): every snapshot request aborted, so the hourly photo fallback shows.
test.beforeEach(async ({ page }) => {
  if (process.env.NO_SNAPS) await page.route('**/data/snaps/**', (route) => route.abort())
})

const RAINY = '/#/trust/x/915/2026-08-31?hour=16'
const DRY = '/#/trust/x/938/2026-08-26?hour=18&slot=1830'

test('Trust city shows the usable-photos-in-rain tile', async ({ page }) => {
  await page.goto('/#/trust')
  const tile = page.locator('.kpi', { hasText: 'Usable photos in rain' })
  await expect(tile).toBeVisible()
  await expect(tile).toContainText('No clear change')
  await expect(tile).toContainText('rain vs dry hours · 97 cameras')
  await expect(tile.locator('.tag-ai')).toHaveCount(0)
})

test('Trust city hides the rain tile when an hour window is open', async ({ page }) => {
  await page.goto('/#/trust?day=2026-08-31&hour=16')
  await expect(page.locator('.kpi', { hasText: 'Usable slots' })).toBeVisible()
  await expect(page.locator('.kpi', { hasText: 'Usable photos in rain' })).toHaveCount(0)
})

test('Exploratory rain view: short answer, two bars, two arrow links, the long text in the notes', async ({ page }) => {
  await page.goto('/#/validation/exploratory/rain')
  const card = page.locator('.card', { hasText: "Why we don't report a rain effect" })
  await expect(card).toBeVisible()
  await expect(card.locator('.rain-answer')).toHaveText("Inside the AI's error")
  await expect(card).toContainText('2 points lower in rain vs 20 points missed')
  await expect(card.locator('.bar-row')).toHaveCount(2)
  await expect(card).toContainText('−2.2 points')
  await expect(card).toContainText('−19.6 points')
  // No "pp" jargon, ratio or rider wording in the visible text; no visible sentence beyond a short line.
  const visible = await card.evaluate((el) => {
    const clone = el.cloneNode(true) as HTMLElement
    clone.querySelectorAll('details').forEach((node) => node.remove())
    return clone.innerText
  })
  expect(visible).not.toMatch(/\bpp\b/)
  expect(visible).not.toContain('×')
  expect(visible.toLowerCase()).not.toContain('rider')
  // The full sentence and the camera-set difference sit in the folded notes.
  await card.getByText('Notes and sources').click()
  await expect(card).toContainText('sits inside that error')
  await expect(card).toContainText('a different set from the 92 here')
  expect(await card.innerText()).not.toMatch(/×|rider/i)
  // The old usable-photos card is gone.
  await expect(page.getByText('Usable photos in rain hours')).toHaveCount(0)
  await expect(page.getByText('median change in usable photos')).toHaveCount(0)
  const quality = card.getByRole('link', { name: 'Photo quality in rain: no clear change' })
  await expect(quality).toBeVisible()
  const example = card.getByRole('link', { name: 'See a rain photo' })
  expect(await example.getAttribute('href')).toBe(`#/trust/${encodeURIComponent('บางกะปิ')}/938/2026-08-29?hour=15&slot=1530`)
  await quality.click()
  await expect(page).toHaveURL(/#\/trust$/)
  // The dry-vs-rain chart is still there.
  await page.goto('/#/validation/exploratory/rain')
  await expect(page.getByText('AI motorcycle share, dry vs rain hours')).toBeVisible()
})

test('rainy hour page names the rain and the gauge distance', async ({ page }) => {
  await page.goto(RAINY)
  const line = page.locator('.snap-rain')
  await expect(line).toContainText('13.5 mm rain', { timeout: 20_000 })
  await expect(line).toContainText('gauge 726 m')
  // One line.
  const height = await line.evaluate((el) => el.getBoundingClientRect().height)
  expect(height).toBeLessThan(26)
  // No live region (it would announce on every slot step), and it reads after the photo-status message.
  expect(await line.getAttribute('aria-live')).toBeNull()
  expect(await line.locator('[aria-live]').count()).toBe(0)
  if (await page.locator('.snap-note').count() === 0) return
  const after = await page.locator('.snap-note').evaluate((note) => !!(note.compareDocumentPosition(document.querySelector('.snap-rain')!) & Node.DOCUMENT_POSITION_FOLLOWING))
  expect(after).toBe(true)
})

test('dry hour page says there is no rain at the nearest gauge', async ({ page }) => {
  await page.goto(DRY)
  await expect(page.locator('.snap-rain')).toContainText('No rain · gauge 731 m', { timeout: 20_000 })
})

test('rain line keeps the hour page in one screen with the whole photo visible', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(RAINY)
  await expect(page.locator('.snap-rain')).toContainText('13.5 mm', { timeout: 20_000 })
  // The one-screen fit and whole-photo rules belong to the snapshot viewer; the hourly fallback has its own layout.
  if (await page.locator('.snap-figure').count() === 0) return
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
  await expect(line).toContainText('Rain: not available', { timeout: 20_000 })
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

test('without snapshot videos the hourly photo fallback shows the rain line and follows the hour', async ({ page }) => {
  await page.route('**/data/snaps/**', (route) => route.abort())
  await page.goto(RAINY)
  await expect(page.locator('.snap-viewer')).toHaveCount(0)
  const strip = page.locator('.photo-strip')
  await expect(strip).toBeVisible({ timeout: 20_000 })
  const line = strip.locator('.snap-rain')
  await expect(line).toContainText('13.5 mm rain', { timeout: 20_000 })
  await expect(line).toContainText('gauge 726 m')
  // It reads after the photo's caption (AI count), and updates when another hour is chosen.
  expect(await strip.locator('figcaption').evaluate((cap) => !!(cap.compareDocumentPosition(document.querySelector('.photo-strip .snap-rain')!) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true)
  await strip.getByRole('button', { name: /^08/ }).click()
  await expect(line).not.toContainText('13.5 mm')
  await expect(line).toContainText(/(No rain|mm rain|not available)/)
})

/** Open a tip and check that its pop lies inside the window and inside every ancestor that clips it. */
async function expectTipInside(page: import('@playwright/test').Page, button: import('@playwright/test').Locator) {
  await button.scrollIntoViewIfNeeded()
  await button.click()
  const pop = page.locator('.info-tip-pop')
  await expect(pop).toBeVisible()
  const result = await pop.evaluate((node) => {
    const rect = node.getBoundingClientRect()
    const slack = 1
    const problems: string[] = []
    if (rect.left < -slack || rect.top < -slack || rect.right > window.innerWidth + slack || rect.bottom > window.innerHeight + slack) problems.push(`viewport ${JSON.stringify(rect)}`)
    for (let parent = node.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
      const style = getComputedStyle(parent)
      const box = parent.getBoundingClientRect()
      if (style.overflowX !== 'visible' && (rect.left < box.left - slack || rect.right > box.right + slack)) problems.push(`x-clip ${parent.className}`)
      if (style.overflowY !== 'visible' && (rect.top < box.top - slack || rect.bottom > box.bottom + slack)) problems.push(`y-clip ${parent.className}`)
    }
    return problems
  })
  expect(result).toEqual([])
}

for (const width of [1440, 1024, 390]) {
  test(`rain tip on the hour page stays on screen at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    await page.goto(RAINY)
    const button = page.locator('.snap-rain').getByRole('button', { name: 'About this rain reading' })
    await expect(button).toBeVisible({ timeout: 20_000 })
    await expectTipInside(page, button)
  })
}

for (const width of [1440, 390]) {
  test(`Trust rain tile tip stays on screen at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    await page.goto('/#/trust')
    const tile = page.locator('.kpi', { hasText: 'Usable photos in rain' })
    await expectTipInside(page, tile.getByRole('button', { name: 'About usable photos in rain' }))
  })
}

test('the warning card keeps the metric claim and the association note visible', async ({ page }) => {
  await page.goto('/#/validation/exploratory/rain')
  const card = page.locator('.card', { hasText: "Why we don't report a rain effect" })
  await expect(card.locator('.metric-claim')).toBeVisible()
  await expect(card.locator('.metric-claim')).toContainText('not a causal effect')
  await expect(card.getByRole('img', { name: /Rain minus dry: .*95% range/ })).toBeVisible()
})
