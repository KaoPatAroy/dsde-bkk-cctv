// Coverage gaps from the feature audit: header search, Trust filters and day navigation, photo day picker,
// Atlas CSV + caveats, Pipeline "go to the result", help panel. Real clicks on the real pages.
import type { Locator, Page } from '@playwright/test'
import { expect, test } from './fixtures'

/** The map key starts folded on small maps; open it before reading it. */
async function openKey(scope: Page | Locator) {
  await expect(scope.locator('.map-key').first()).toBeVisible()
  const folded = scope.locator('.map-key.is-folded .map-key-toggle').first()
  if (await folded.isVisible().catch(() => false)) await folded.click()
  await expect(scope.locator('.map-key-items').first()).toBeVisible()
}

async function open(page: Page, hash: string) {
  await page.goto(`/#${hash}`)
  await expect(page.locator('h1').first()).toBeVisible()
}

// E2E_NO_SNAPS=1 hides the snapshot videos, so a local run sees what CI sees (snaps/ is not committed).
test.beforeEach(async ({ page }) => {
  if (process.env.E2E_NO_SNAPS) await page.route('**/data/snaps/**', (route) => route.fulfill({ status: 404, body: '' }))
})

/** Snapshot videos (snaps/, contract 0.8.0) are optional and absent in CI; then the day page shows hourly photos. */
async function snapsShown(page: Page) {
  await expect(page.locator('#day-photos')).toBeVisible()
  return page.locator('.snap-viewer').isVisible()
}

test('Header search: typing a camera number opens that camera', async ({ page }) => {
  await open(page, '/')
  const search = page.getByRole('combobox', { name: /Find a camera/ }).or(page.getByLabel(/Find a camera/)).first()
  await search.fill('395')
  await search.press('Enter')
  await expect(page).toHaveURL(/#\/trust\/.+\/395/)
  await expect(page.locator('h1')).toContainText('CAM-395')
})

test('Help: "How to read" opens and closes', async ({ page }) => {
  await open(page, '/')
  await page.getByRole('button', { name: /How to read/ }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
})

test('Trust city: a level filter narrows the camera list', async ({ page }) => {
  await open(page, '/trust?view=cameras')
  const chip = page.locator('.filter-chip', { hasText: 'Under 85% usable' })
  await chip.click()
  await expect(page).toHaveURL(/level=low/)
  await expect(chip).toHaveAttribute('aria-pressed', 'true')
  await page.locator('.filter-chip', { hasText: 'All' }).first().click()
  await expect(page).not.toHaveURL(/level=/)
})

test('Day page: previous / next day keeps the camera and changes the date', async ({ page }) => {
  await open(page, '/trust/x/395/2026-08-28')
  await page.getByRole('link', { name: /29 Aug/ }).first().click()
  await expect(page).toHaveURL(/395\/2026-08-29/)
  await page.getByRole('link', { name: /28 Aug/ }).first().click()
  await expect(page).toHaveURL(/395\/2026-08-28/)
})

test('Camera page: the photo day picker switches the hourly photos', async ({ page }) => {
  await open(page, '/trust/x/395')
  const picker = page.locator('.photo-days')
  await expect(picker).toBeVisible()
  await picker.getByRole('button', { name: /27 Aug/ }).click()
  await expect(page.getByText(/Hourly photos, .*27 Aug/)).toBeVisible()
  await expect(page.locator('.photo-figure img').first()).toHaveAttribute('src', /frames\/395\/2026-08-27\//)
})

test('Atlas: CSV downloads the list; caveats open and close', async ({ page }) => {
  await open(page, '/atlas?queue=check_camera')
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /CSV/ }).click()])
  expect(download.suggestedFilename()).toMatch(/atlas-check_camera\.csv/)
  const caveats = page.locator('details.caveats-fold')
  await caveats.locator('summary').click()
  await expect(caveats).toHaveAttribute('open', '')
  await caveats.locator('summary').click()
  await expect(caveats).not.toHaveAttribute('open', '')
})

test('Pipeline: "Go to the result" leads to the matching page', async ({ page }) => {
  await open(page, '/pipeline/src_bma_counts')
  await page.locator('#pipe-detail').getByRole('link', { name: /Go to the result/ }).click()
  await expect(page).toHaveURL(/#\/atlas\?queue=count_by_hand/)
})

test('Atlas: the no-traffic-count list names the gap, not "count here by hand"', async ({ page }) => {
  await open(page, '/atlas?queue=count_by_hand')
  const list = page.locator('.panel', { hasText: /No traffic count nearby \(\d+\)/ })
  await expect(list.locator('.queue-sub-lead')).toHaveText('These places need a traffic study.')
  await expect(list).toContainText(/no OTP 2022 or BMA 2026 traffic count within 150 m\.\s*Showing \d+ of \d+/)
  // The header and the expanded map count the whole gap, not only the capped list.
  await expect(page.getByText(/\d+ of \d+ cameras with good photos but no traffic count nearby/)).toBeVisible()
  await page.getByRole('button', { name: /Expand/ }).first().click()
  await expect(page.locator('.map-side-purpose')).toContainText(/need a traffic study.*Showing \d+ of \d+/)
  await page.keyboard.press('Escape')
  await open(page, '/atlas?queue=count_by_hand')
  await expect(page.getByText('Count here by hand')).toHaveCount(0)
  await list.locator('.atlas-row').first().click()
  const detail = page.locator('.atlas-row-detail')
  await expect(detail).toContainText(/usable photo, so a traffic study here can be checked against the photos/)
  await expect(detail).toContainText(/motorcycles people marked in the photos\. The AI failed the pre-set accuracy rule/)
  await expect(detail).toContainText(/No OTP 2022 or BMA 2026 count within 150 m\. Nearest OTP sensor: [\d,]+ m\./)
  await expect(detail).not.toContainText(/hand count|hand-counted/)
  // Other pages name the same gap with the same total.
  await open(page, '/')
  // The capped list shows its total beside its number: "35 / 20 of 66 / 10".
  await expect(page.locator('.kpi', { hasText: 'Atlas actions' }).locator('.kpi-of')).toHaveText(/of \d+/)
  await expect(page.locator('.kpi', { hasText: 'Atlas actions' })).toContainText('no traffic count nearby')
  await expect(page.locator('.kpi', { hasText: 'Atlas actions' }).getByRole('link', { name: /\d+ of \d+ cameras with good photos but no traffic count nearby/ })).toHaveCount(1)
})

test('Overview: Breakdowns shows the camera map, and its table view switches', async ({ page }) => {
  await open(page, '/')
  await page.getByRole('button', { name: 'Breakdowns', exact: true }).click()
  const card = page.locator('.panel', { hasText: 'Cameras by usable level' })
  await expect(card.locator('.map-frame')).toBeVisible()
  await openKey(card)
  await expect(card.locator('.map-key-items')).toContainText('Camera, 95%+ usable')
  await card.getByRole('button', { name: 'Table', exact: true }).click()
  await expect(card.locator('table')).toBeVisible()
  await card.getByRole('button', { name: 'Chart', exact: true }).click()
  await expect(card.locator('.map-frame')).toBeVisible()
})


test('Validation: unknown links lead back; an unknown view goes to the answer', async ({ page }) => {
  await page.goto('/#/validation/band/zzz')
  await page.getByRole('link', { name: 'Back to Validation' }).click()
  await expect(page).toHaveURL(/#\/validation$/)
  await page.goto('/#/validation?view=zzz')
  await expect(page).toHaveURL(/#\/validation$/)
})

test('Pipeline: opening a box keeps the diagram at the same size (details float beside it)', async ({ page }) => {
  await open(page, '/pipeline')
  const scale = () => page.locator('.pipe-canvas').evaluate((el) => getComputedStyle(el).transform)
  await page.waitForTimeout(600)
  const before = await scale()
  await page.locator('#pipe-detect').click()
  await expect(page.locator('#pipe-detail')).toBeVisible()
  await page.waitForTimeout(600)
  expect(await scale()).toBe(before)
})

test('Lists keep their scroll position when you come back', async ({ page }) => {
  await open(page, '/trust?view=cameras')
  const list = page.locator('.pane-scroll').first()
  await expect(list.locator('tbody tr').nth(30)).toBeVisible({ timeout: 15_000 }).catch(() => undefined)
  await list.evaluate((el) => { el.scrollTop = 400 })
  await page.waitForTimeout(300)
  const kept = await list.evaluate((el) => el.scrollTop)
  test.skip(kept < 100, 'list is too short to scroll at this window size')
  await page.goto('/#/trust/x/395')
  await expect(page.locator('h1')).toContainText('CAM-395')
  await page.goBack()
  await expect(page).toHaveURL(/view=cameras/)
  await expect.poll(() => page.locator('.pane-scroll').first().evaluate((el) => el.scrollTop), { timeout: 5000 }).toBeGreaterThan(kept - 40)
})


test('Camera page: no issues card; legend pills open details on hover and show one issue on click', async ({ page }) => {
  await open(page, '/trust/x/150')
  await expect(page.locator('.issues-summary')).toHaveCount(0)
  const legend = page.locator('.issue-legend').first()
  await expect(legend.locator('.issue-pill')).toHaveCount(3)
  const frozen = legend.locator('.issue-pill', { hasText: 'Frozen image' })
  await frozen.hover()
  const pop = page.locator('.issue-pop')
  await expect(pop).toContainText('unchanged')
  await expect(pop).toContainText('longest run')
  await expect(pop.getByRole('link', { name: /See a photo/ })).toBeVisible()
  await frozen.click()
  await expect(page).toHaveURL(/issue=frozen/)
  await expect(frozen).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.issue-mark-note')).toContainText('Frozen image')
  await expect(page.locator('.issue-mark-legend')).toContainText('Longest run')
  await expect.poll(() => page.locator('.heat-cell.is-marked-strong').count()).toBeGreaterThan(0)
  await page.locator('.issue-mark-note').getByRole('button', { name: /Stop showing/ }).click()
  await expect(page.locator('.issue-mark-note')).toHaveCount(0)
  await frozen.hover()
  await page.locator('.issue-pop').getByRole('link', { name: /See a photo/ }).click()
  await expect(page).toHaveURL(/\/150\/2026-08-\d\d\?hour=\d+&issue=frozen/)
  await expect(page.locator('.issue-mark-note')).toContainText('Frozen image')
  await expect(page.locator('.issue-mark-legend')).toContainText("Shown issue's slots")
  await expect.poll(() => page.locator('.slot-cell.is-marked').count()).toBeGreaterThan(0)
  if (await snapsShown(page)) {
    await expect(page.locator('.slot-cell.is-selected')).toHaveClass(/is-marked/)
  } else {
    await expect(page.locator('.photo-thumb.is-selected')).toBeVisible()
    await expect(page.locator('#day-photos .photo-issues')).toContainText('Frozen image')
  }
})

test('Day page: night pill details read in plain words; clicking it marks the night slots', async ({ page }) => {
  await open(page, '/trust/x/124/2026-08-28')
  const night = page.locator('.issue-pill', { hasText: 'Dark night view' })
  await night.focus()
  await expect(page.locator('.issue-pop')).toContainText('hardest to see')
  await expect(page.locator('.issue-pop')).toContainText('Measured:')
  await night.click()
  await expect(page).toHaveURL(/issue=night_visibility/)
  await expect.poll(() => page.locator('.slot-cell.is-marked').count()).toBeGreaterThan(0)
  await expect(page.locator('.slot-hour-label.is-marked-col')).toHaveCount(3)
  await expect(page.locator('.issue-mark-legend')).toContainText('Night hours')
})

test('Atlas camera reason links to where it shows on the camera page', async ({ page }) => {
  await open(page, '/atlas?queue=check_camera&item=150')
  await page.locator('.reason-go').first().click()
  await expect(page).toHaveURL(/\/150\?issue=/)
  await expect(page.locator('.issue-mark-note')).toBeVisible()
})

test('Camera issues are marked without any click: dots + legend on heatmap and strip, chips on the photo', async ({ page }) => {
  await open(page, '/trust/x/150')
  await expect.poll(() => page.locator('.heat-cell .issue-dots').count()).toBeGreaterThan(0)
  const legend = page.locator('.issue-legend').first()
  await expect(legend).toContainText('Frozen image')
  await expect(legend).toContainText('Camera-specific loss')
  await expect(legend).toContainText('Clock setting')
  await open(page, '/trust/x/150/2026-08-28?hour=19')
  await expect(page.locator('.issue-legend')).toContainText('hover for details')
  if (await snapsShown(page)) {
    const dotted = page.locator('.slot-cell').filter({ has: page.locator('.issue-dots') }).first()
    await dotted.click()
    await expect(page.locator('.snap-side .photo-issues')).toContainText('Camera-specific loss')
    await expect(page.locator('.snap-side .photo-issues')).toContainText('Clock setting')
  } else {
    // Hourly photos: 07h holds the 07:50 blank slot (loss dot).
    await open(page, '/trust/x/150/2026-08-28?hour=7')
    await expect(page.locator('#day-photos .photo-issues')).toContainText('Camera-specific loss')
    await expect(page.locator('#day-photos .photo-issues')).toContainText('Clock setting')
  }
  await open(page, '/trust/x/124')
  await expect.poll(() => page.locator('.photo-thumb .thumb-dots').count()).toBeGreaterThan(0)
})

test('Clock setting is a bar over the hours (heatmap) and the slots (day strip); none without the issue', async ({ page }) => {
  await open(page, '/trust/x/150')
  await expect(page.locator('#camera-heatmap .issue-span')).toContainText('Clock setting')
  await expect(page.locator('#camera-heatmap .issue-span')).toContainText('every hour')
  await expect(page.locator('.heat-cell').first()).toHaveAttribute('aria-label', /Clock setting/)
  await open(page, '/trust/x/150/2026-08-28')
  await expect(page.locator('#day-strip .issue-span')).toContainText('every slot')
  await open(page, '/trust/x/1028')
  await expect(page.locator('.heat-cell').first()).toBeVisible()
  await expect(page.locator('.issue-span')).toHaveCount(0)
})

test('Camera-specific loss never marks a frozen slot (frozen has its own pattern)', async ({ page }) => {
  await open(page, '/trust/x/150/2026-08-27')
  await expect.poll(() => page.locator('.slot-cell.cat-frozen').count()).toBeGreaterThan(0)
  await expect(page.locator('.slot-cell.cat-frozen .issue-dots')).toHaveCount(0)
  await open(page, '/trust/x/150/2026-08-28')
  const dotted = page.locator('.slot-cell').filter({ has: page.locator('.issue-dots') })
  await expect.poll(() => dotted.count()).toBeGreaterThan(0)
  await expect(page.locator('.slot-cell.cat-frozen .issue-dots')).toHaveCount(0)
  if (await snapsShown(page)) {
    await dotted.first().click()
    await expect(page.locator('.snap-side .photo-issues')).toContainText('Camera-specific loss')
    await expect(page.locator('.snap-side .photo-issues')).not.toContainText('Frozen image')
  } else {
    await open(page, '/trust/x/150/2026-08-28?hour=7')
    await expect(page.locator('#day-photos .photo-issues')).toContainText('Camera-specific loss')
  }
})
