// Audit round 1 (expanded-map side panel + Trust hour page): URL repair, defaults, counts, Esc / Back, phone width.
import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'

/** Day photos for one camera-day built from the committed frame_quality.json (no real video needed). */
async function mockSnaps(page: Page, cameraId: string, date: string) {
  const response = await page.request.get('/data/frame_quality.json')
  const quality: Array<{ camera_id: string; ts: string; status: string }> = await response.json()
  const slots = quality.filter((row) => row.camera_id === cameraId && row.ts.startsWith(date)).map(({ ts, status }, frame) => ({
    ts, status, frame: status === 'missing' ? null : frame, boxes: null, ai_vehicles: null, ai_motorcycles: null,
  }))
  const video = `snaps/${cameraId}/${date}.mp4`
  await page.route(`**/data/snaps/${cameraId}/${date}.json`, (route) => route.fulfill({
    json: { video, fps: 1, width: 352, height: 288, box_scale: 1000, classes: [], slots },
  }))
  await page.route(`**/data/${video}`, (route) => route.fulfill({ status: 204 }))
}

async function expandMap(page: Page, hash: string) {
  await page.goto(`/#${hash}`)
  await expect(page.locator('.map-expand').first()).toBeVisible()
  await page.locator('.map-expand').first().click()
  await expect(page.locator('.map-frame.is-expanded .map-side')).toBeVisible()
}

test('L4: a ?slot= that is not in the opened hour snaps to a slot in that hour and the URL is rewritten', async ({ page }) => {
  await mockSnaps(page, '938', '2026-08-26')
  await page.goto('/#/trust/x/938/2026-08-26?hour=18&slot=0705')
  await expect(page).toHaveURL(/hour=18&slot=18[0-5]0$/)
  const shown = page.url().match(/slot=(\d{4})/)![1]
  await expect(page.locator('.snap-clock')).toHaveText(`${shown.slice(0, 2)}:${shown.slice(2)}`)
  // A value that is not a time at all behaves the same way.
  await page.goto('/#/trust/x/938/2026-08-26?hour=18&slot=banana')
  await expect(page).toHaveURL(/hour=18&slot=18[0-5]0$/)
})

test('L5: a day opened without an hour starts on a usable photo, not a frozen one', async ({ page }) => {
  await mockSnaps(page, '938', '2026-08-26')
  await page.goto('/#/trust/x/938/2026-08-26')
  await expect(page.locator('.snap-clock')).toHaveText(/\d\d:\d\d/)
  await expect(page.locator('.slot-cell.is-selected')).toHaveClass(/cat-ok/)
  await expect(page.locator('.snap-alert-bar')).toHaveCount(0)
})

test('L6: the data-gap panel counts the districts its list shows', async ({ page }) => {
  await expandMap(page, '/atlas?queue=data_gap')
  const text = await page.locator('.map-side-purpose').innerText()
  const districts = Number(/(\d+) districts?/.exec(text)?.[1])
  expect(districts).toBeGreaterThan(0)
  await expect(page.locator('.map-side-row[aria-expanded]')).toHaveCount(districts)
  expect(text).not.toMatch(/\d+ places/)
})

test('L7: Esc in a place\'s reasons goes back to the list; a second Esc closes the map', async ({ page }) => {
  await expandMap(page, '/atlas?queue=check_camera')
  await page.locator('.map-side-row', { hasText: 'CAM-150' }).first().click()
  await page.locator('.place-card').getByRole('button', { name: 'Show its reasons' }).click()
  await expect(page.locator('.map-side-detail')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.map-side-detail')).toHaveCount(0)
  await expect(page.locator('.map-frame.is-expanded')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.map-frame.is-expanded')).toHaveCount(0)
})

test('L8: the browser Back button closes the full-screen map instead of leaving the page', async ({ page }) => {
  await expandMap(page, '/atlas?queue=check_camera')
  await page.goBack()
  await expect(page.locator('.map-frame.is-expanded')).toHaveCount(0)
  await expect(page).toHaveURL(/#\/atlas\?queue=check_camera/)
  // Closing with Esc leaves no extra entry behind: one Back from the page itself leaves it.
  await page.locator('.map-expand').first().click()
  await expect(page.locator('.map-frame.is-expanded')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.map-frame.is-expanded')).toHaveCount(0)
  await expect(page).toHaveURL(/#\/atlas\?queue=check_camera/)
})

test('L3: with the side panel open there is one close control (the panel\'s), no second one on the map', async ({ page }) => {
  await expandMap(page, '/trust')
  await expect(page.locator('.map-frame.is-expanded .map-expand')).toHaveCount(0)
  await expect(page.locator('.map-frame.is-expanded').getByRole('button', { name: /^Close/ })).toHaveCount(1)
})

test('L1: at 390 px the expanded panel is a full-width sheet and the page does not scroll sideways', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#/atlas?queue=check_camera')
  await expect(page.locator('.map-expand').first()).toBeVisible()
  const noSideScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
  expect(await noSideScroll()).toBe(true)
  await page.locator('.map-expand').first().click()
  await expect(page.locator('.map-frame.is-expanded .map-side')).toBeVisible()
  expect(await noSideScroll()).toBe(true)
  // Measure once the panel has settled: right after the click it can still be at its smaller opening size.
  await expect.poll(async () => (await page.locator('.map-side').boundingBox())?.width ?? 0).toBeGreaterThan(340)
  const panel = (await page.locator('.map-side').boundingBox())!
  expect(panel.x + panel.width).toBeLessThanOrEqual(390)
  const title = (await page.locator('.map-side-head h2').boundingBox())!
  expect(title.height).toBeLessThan(60)
  // The sheet starts small so the map keeps most of the screen: no rows until "List" opens it.
  await expect(page.locator('.map-side-row').first()).toBeHidden()
  const mapRoom = (await page.locator('.map-side').boundingBox())!
  expect(mapRoom.y).toBeGreaterThan(844 * 0.6)
  await page.locator('.map-side-sheet-toggle').click()
  await page.locator('.map-side-row', { hasText: 'CAM-150' }).first().click()
  await expect(page.locator('.place-card')).toBeVisible()
  // A pick folds the sheet again; the picked place's card stays in it.
  await expect(page.locator('.map-side.is-peek')).toBeVisible()
  expect(await noSideScroll()).toBe(true)
  const key = (await page.locator('.map-key').boundingBox())!
  expect(key.x).toBeGreaterThanOrEqual(0)
  expect(key.x + key.width).toBeLessThanOrEqual(390)
})
