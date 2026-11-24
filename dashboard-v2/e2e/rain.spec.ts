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

test('Exploratory rain view: both numbers, the ratio sentence, and a link instead of the old card', async ({ page }) => {
  await page.goto('/#/validation/exploratory/rain')
  const card = page.locator('.card', { hasText: "Why we don't report a rain effect" })
  await expect(card).toBeVisible()
  await expect(card).toContainText('−2.2 pp')
  await expect(card).toContainText('−19.6 pp')
  await expect(card).toContainText(/about 9× bigger than the change it reports/)
  await expect(page.getByText('Usable photos in rain hours')).toHaveCount(0)
  await expect(page.getByText('median change in usable photos')).toHaveCount(0)
  const link = page.getByRole('link', { name: 'see Trust' })
  await expect(link).toBeVisible()
  await link.click()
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
