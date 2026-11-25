// Audit round 2: phone layout of the hour page, focus after Esc, the data-driven outage window, list focus ring.
import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'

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

test('R6: the hour page at 390 px stacks photo, info and lost times with no horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockSnaps(page, '938', '2026-08-26')
  await page.goto('/#/trust/x/938/2026-08-26?hour=18&slot=1830')
  await expect(page.locator('.snap-figure')).toBeVisible()
  await page.waitForTimeout(400)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  const play = (await page.locator('.snap-play').boundingBox())!
  expect(play.x + play.width).toBeLessThanOrEqual(390)
  const photo = (await page.locator('.snap-figure').boundingBox())!
  const lost = (await page.locator('.lost-times').boundingBox())!
  expect(lost.y).toBeGreaterThan(photo.y + photo.height)
})

test('R16: Esc from a place\'s reasons returns focus to its row in the list', async ({ page }) => {
  await page.goto('/#/atlas?queue=check_camera')
  await page.locator('.map-expand').first().click()
  await page.locator('.map-side-row', { hasText: 'CAM-150' }).first().click()
  await page.locator('.place-card').getByRole('button', { name: 'Show its reasons' }).click()
  await expect(page.locator('.map-side-detail')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.map-side-detail')).toHaveCount(0)
  await expect(page.locator('.map-side-row.is-selected')).toBeFocused()
})

test('R18: the Trust outage note names a window read from the 10-minute data (about 06:00 to 08:49)', async ({ page }) => {
  await page.goto('/#/trust/x/915/2026-08-27')
  const note = page.locator('#day-strip .outage-note')
  await expect(note).toContainText(/06:00–08:\d9: .*no usable photo at the same time: a shared outage, not zero traffic/)
  await expect(note).not.toContainText('06:00–08:00')
  // A day without an outage says nothing about one.
  await page.goto('/#/trust/x/915/2026-08-28')
  await expect(page.locator('#day-strip')).toBeVisible()
  await expect(page.locator('#day-strip .outage-note')).toHaveCount(0)
})

test('R18: Overview, Trust city and the day page name the same shared-outage window', async ({ page }) => {
  await page.goto('/#/trust/x/915/2026-08-27')
  const dayNote = await page.locator('#day-strip .outage-note').innerText()
  const window = /(\d\d:\d\d–\d\d:\d\d):/.exec(dayNote)![1]
  expect(window).toMatch(/^06:00–08:\d9$/)
  await page.goto('/#/')
  await expect(page.locator('.panel-foot', { hasText: 'shared outage' }).first()).toContainText(window)
  await expect(page.locator('body')).not.toContainText('06:00–08:00:')
  await page.goto('/#/trust?view=cameras&day=2026-08-27')
  await expect(page.locator('.page-answer')).toContainText(window)
})

test('R4: the first list row\'s focus ring is not clipped by the list', async ({ page }) => {
  await page.goto('/#/atlas?queue=check_camera')
  await page.locator('.map-expand').first().click()
  const first = page.locator('.map-side-row').first()
  await first.focus()
  // outline 2 px + offset 1 px must fit above the row inside the scrolling list, once the expand animation (a scale) is over
  await expect.poll(() => page.evaluate(() => {
    const frame = document.querySelector('.map-frame.is-expanded')!
    if (frame.getAnimations().some((animation) => animation.playState === 'running')) return -1
    const list = document.querySelector('.map-side-list')!.getBoundingClientRect()
    const row = document.querySelector('.map-side-row')!.getBoundingClientRect()
    return row.top - list.top
  })).toBeGreaterThanOrEqual(3)
})
