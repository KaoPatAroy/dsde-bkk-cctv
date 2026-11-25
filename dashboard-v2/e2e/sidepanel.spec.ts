// Expanded map side panel (Atlas and Trust share it): reasons visible in one view, focus kept inside the
// dialog and returned on close, a compact card that leaves the list most of the panel.
import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'

async function expandMap(page: Page, hash: string) {
  await page.goto(`/#${hash}`)
  await expect(page.locator('.map-expand').first()).toBeVisible()
  await page.locator('.map-expand').first().click()
  await expect(page.locator('.map-frame.is-expanded .map-side')).toBeVisible()
}

test('Expanded Atlas map: "Show its reasons" shows the reasons inside the side panel, with a way back', async ({ page }) => {
  await expandMap(page, '/atlas?queue=check_camera')
  await page.locator('.map-side-row', { hasText: 'CAM-150' }).first().click()
  const card = page.locator('.place-card')
  await expect(card).toContainText('CAM-150')
  await card.getByRole('button', { name: 'Show its reasons' }).click()
  const detail = page.locator('.map-side-detail')
  await expect(detail).toBeVisible()
  await expect(detail.locator('.reason-detail li').first()).toBeVisible()
  await expect(page).toHaveURL(/item=/)
  // The reasons are inside the visible panel, not behind the full-screen map.
  const panel = await page.locator('.map-side').boundingBox()
  const reason = await detail.locator('.reason-detail li').first().boundingBox()
  expect(reason && panel && reason.x >= panel.x && reason.x + reason.width <= panel.x + panel.width + 1).toBe(true)
  await detail.getByRole('button', { name: 'Back to the list' }).click()
  await expect(page.locator('.map-side-detail')).toHaveCount(0)
  await expect(page.locator('.map-side-row.is-selected')).toContainText('CAM-150')
})

test('Expanded map: focus is trapped inside the dialog, Esc closes it and focus returns to Expand', async ({ page }) => {
  await expandMap(page, '/trust')
  const inside = () => page.evaluate(() => Boolean(document.activeElement?.closest('.map-frame.is-expanded')))
  for (let i = 0; i < 45; i += 1) {
    await page.keyboard.press('Tab')
    expect(await inside()).toBe(true)
  }
  for (let i = 0; i < 12; i += 1) {
    await page.keyboard.press('Shift+Tab')
    expect(await inside()).toBe(true)
  }
  await page.keyboard.press('Escape')
  await expect(page.locator('.map-frame.is-expanded')).toHaveCount(0)
  expect(await page.evaluate(() => document.activeElement?.classList.contains('map-expand'))).toBe(true)
})

test('Expanded map: the panel says what the list is, and the in-panel Close button works', async ({ page }) => {
  await expandMap(page, '/atlas?queue=check_camera')
  await expect(page.locator('.map-side-purpose')).toContainText('most reasons first')
  await page.locator('.map-side-exit').click()
  await expect(page.locator('.map-frame.is-expanded')).toHaveCount(0)
  await expandMap(page, '/trust')
  await expect(page.locator('.map-side-purpose')).toContainText('study cameras')
})

test('Expanded map: with a camera selected the list still shows at least 10 rows', async ({ page }) => {
  await expandMap(page, '/atlas?queue=check_camera')
  await page.locator('.map-side-row', { hasText: 'CAM-150' }).first().click()
  await expect(page.locator('.place-card')).toBeVisible()
  const card = await page.locator('.place-card').boundingBox()
  expect(card && card.height).toBeLessThanOrEqual(135)
  const visibleRows = await page.evaluate(() => {
    const list = document.querySelector('.map-side-list')!.getBoundingClientRect()
    return Array.from(document.querySelectorAll('.map-side-row')).filter((row) => {
      const box = row.getBoundingClientRect()
      return box.top >= list.top - 1 && box.bottom <= list.bottom + 1
    }).length
  })
  expect(visibleRows).toBeGreaterThanOrEqual(10)
  // Rows expose the selection and the full name on hover.
  await expect(page.locator('.map-side-row.is-selected')).toHaveAttribute('aria-current', 'true')
  expect(await page.locator('.map-side-row').first().getAttribute('title')).toBeTruthy()
})

test('Expanded map: the card does not read as traffic flow, and closing it on a camera page clears it', async ({ page }) => {
  await expandMap(page, '/trust/x/395')
  const card = page.locator('.place-card')
  await expect(card).toBeVisible()
  await expect(card).not.toContainText('Traffic:')
  await card.getByRole('button', { name: 'Clear the selection' }).click()
  await expect(page.locator('.place-card')).toHaveCount(0)
})
