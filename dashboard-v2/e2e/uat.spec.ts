// UAT journeys: what a visitor actually does on each page. Data = the committed dashboard/public/data;
// snapshot videos (snaps/) are optional, so those checks accept the hourly-photo fallback.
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
  await expect(detail).toContainText('Open camera page')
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
  await openKey(page)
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

test('Validation: headline numbers lead, fine print starts folded, tips stay on screen', async ({ page }) => {
  for (const path of ['/validation', '/validation?view=time', '/validation/band/night', '/validation/band/day/road', '/validation?view=classes', '/validation/exploratory/street-types']) {
    await open(page, path)
    const notes = page.locator('.fold-notes').first()
    await expect(notes).toBeVisible()
    // Every fold starts closed; one click opens it.
    expect(await page.locator('.fold-notes[open]').count(), `a note is open on ${path}`).toBe(0)
    await notes.locator('summary').click()
    await expect(notes).toHaveAttribute('open', '')
    await expect(notes.locator('.fold-notes-body')).toBeVisible()
  }
  await open(page, '/validation')
  await expect(page.locator('.measure-big').first()).toContainText(/1 in \d+|None/)
  // The tip beside "How we checked" sits near the left edge: it must open rightwards, inside the window.
  await page.locator('.how-checked .info-tip-btn').hover()
  const pop = page.locator('.how-checked .info-tip-pop')
  await expect(pop).toBeVisible()
  const box = (await pop.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(1440)
})

test('Validation: two-person agreement and the "no AI box" card show the exported numbers, one screen', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page, '/validation')
  const steps = page.locator('.how-steps')
  await expect(steps).toContainText('2 people agree · ICC 0.89')
  await expect(steps.locator('li[title*="ICC runs from 0"]')).toHaveCount(1)
  await expect(steps.locator('li[title*="20 photos"]')).toHaveCount(1)
  const card = page.locator('.next-card-static')
  await expect(card).toContainText('No AI box at all')
  await expect(card).toContainText('Exploratory')
  await expect(card).toContainText('84%')
  await expect(card).toContainText('of 76 boxed motorcycles · range 69–94% · 16 cameras')
  await expect(card).toHaveAttribute('title', /one labeller; descriptive, not a population estimate/)
  await expect(card.locator('.tag-small-n')).toHaveCount(0) // 16 cameras > SMALL_N (10): no small-n tag
  await expect(card).toHaveAttribute('title', /Of the 76 motorcycles people boxed \(16 cameras\), 84% got no AI box at all \(95% range 69–94%\)/)
  const fits = await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1)
  expect(fits, 'Validation answer fits 1440x900').toBe(true)
})

test('Trust city clock tile and Overview item show the base of readable clocks', async ({ page }) => {
  await open(page, '/trust')
  const tile = page.locator('.kpi', { hasText: 'Clock setting differs' })
  // The numerator is clock_check.n_off itself, never a recount from camera_health rows.
  const cc = (await (await page.request.get('/data/findings.json')).json()).clock_check as { n_off: number; n_readable: number }
  await expect(tile.locator('.kpi-value')).toHaveText(`${cc.n_off} of ${cc.n_readable}`)
  await expect(tile).toContainText('20 of 56')
  await expect(tile).toContainText('readable clocks off > 2 min')
  await tile.locator('.info-tip-btn').hover()
  await expect(page.locator('.info-tip-pop').first()).toContainText('56 print a time we could read; 44 give no usable clock reading')
  await open(page, '/')
  await expect(page.locator('.att-count', { hasText: String(cc.n_off) }).first()).toBeVisible()
  await expect(page.getByText('Camera clock setting differs (of 56 readable clocks)')).toBeVisible()
  await expect(page.getByText(/44 cameras give no usable clock reading/)).toBeVisible()
})

test('Crash map: show only our 100 cameras, then open one in Trust from the map panel', async ({ page }) => {
  await open(page, '/atlas?queue=data_gap')
  // The crash map opens with only our 100 cameras; the other BMA cameras are one chip away.
  const bma = page.locator('.map-group-chip', { hasText: 'Other BMA cameras' })
  await expect(bma).toHaveAttribute('aria-pressed', 'false')
  await bma.click()
  await expect(bma).toHaveAttribute('aria-pressed', 'true')
  await bma.click()
  await expect(bma).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('.map-group-chip', { hasText: 'Our 100 cameras' })).toHaveAttribute('aria-pressed', 'true')
  await page.locator('.map-expand').first().click()
  await expect(page.locator('.map-side-group', { hasText: 'Our 100 cameras' })).toBeVisible()
  await expect(page.locator('.map-side-group', { hasText: 'Other BMA cameras' })).toHaveCount(0)
  await page.locator('.map-side-search input').fill('CAM-915')
  await page.locator('.map-side-row', { hasText: 'CAM-915' }).click()
  // A row click selects and zooms; it never leaves the page.
  await expect(page).toHaveURL(/queue=data_gap/)
  await expect(page.locator('.place-card')).toContainText('CAM-915')
  await page.locator('.place-card').getByRole('button', { name: 'Open camera page' }).click()
  await expect(page).toHaveURL(/#\/trust\/.+\/915/)
  await expect(page.locator('h1')).toContainText('CAM-915')
})


type ViewMap = { loaded: () => boolean; isMoving: () => boolean; getCenter: () => { lng: number; lat: number }; getZoom: () => number }

test('Maps: hovering dots and areas never moves the map', async ({ page }) => {
  for (const hash of ['/atlas?queue=data_gap', '/trust', '/atlas?queue=check_camera']) {
    await open(page, hash)
    const canvas = page.locator('.map-canvas').first()
    await expect(canvas).toBeVisible()
    await page.waitForFunction(() => {
      const map = (document.querySelector('.map-canvas') as (HTMLElement & { __map?: ViewMap }) | null)?.__map
      return Boolean(map && map.loaded() && !map.isMoving())
    }, undefined, { timeout: 20_000 })
    await page.waitForTimeout(900)
    const view = () => page.evaluate(() => {
      const map = (document.querySelector('.map-canvas') as HTMLElement & { __map: ViewMap }).__map
      const c = map.getCenter()
      return [Number(c.lng.toFixed(5)), Number(c.lat.toFixed(5)), Number(map.getZoom().toFixed(3))]
    })
    const before = await view()
    const box = (await canvas.boundingBox())!
    for (let i = 0; i < 12; i += 1) {
      await page.mouse.move(box.x + box.width * (0.15 + 0.06 * i), box.y + box.height * (0.25 + 0.04 * (i % 6)), { steps: 3 })
      await page.waitForTimeout(80)
    }
    await page.waitForTimeout(900)
    expect(await view(), `map moved on hover at ${hash}`).toEqual(before)
  }
})

test('Maps: one standard key; arrows start off on overview maps; crash map opens uncluttered', async ({ page }) => {
  for (const hash of ['/trust', '/atlas?queue=check_camera']) {
    await open(page, hash)
    await openKey(page)
    await expect(page.locator('.map-key-items')).toContainText('Camera, 95%+ usable')
    await expect(page.locator('.map-arrow-toggle')).toContainText('off')
  }
  await open(page, '/atlas?queue=data_gap')
  await expect(page.locator('.map-group-chip', { hasText: 'Other BMA cameras' })).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('.map-group-chip', { hasText: 'Crashes within 500 m' })).toHaveAttribute('aria-pressed', 'false')
  await openKey(page)
  await expect(page.locator('.map-key-items')).toContainText('District on this list')
})


test('Maps: turning layer chips on and off never moves the map', async ({ page }) => {
  await open(page, '/atlas?queue=data_gap')
  await page.waitForFunction(() => {
    const map = (document.querySelector('.map-canvas') as (HTMLElement & { __map?: ViewMap }) | null)?.__map
    return Boolean(map && map.loaded() && !map.isMoving())
  }, undefined, { timeout: 20_000 })
  await page.waitForTimeout(1200)
  const view = () => page.evaluate(() => {
    const map = (document.querySelector('.map-canvas') as HTMLElement & { __map: ViewMap }).__map
    const c = map.getCenter()
    return [Number(c.lng.toFixed(5)), Number(c.lat.toFixed(5)), Number(map.getZoom().toFixed(3))]
  })
  const before = await view()
  for (const label of ['Other BMA cameras', 'Crashes within 500 m', 'Our 100 cameras']) {
    const chip = page.locator('.map-group-chip', { hasText: label })
    await chip.click()
    await page.waitForTimeout(500)
    await chip.click()
    await page.waitForTimeout(500)
  }
  await page.waitForTimeout(800)
  expect(await view(), 'map moved when a layer chip was toggled').toEqual(before)
})


test('Map side panel: a row zooms to the place; a district row lists the cameras inside it', async ({ page }) => {
  await open(page, '/atlas?queue=data_gap')
  await page.waitForFunction(() => {
    const map = (document.querySelector('.map-canvas') as (HTMLElement & { __map?: ViewMap }) | null)?.__map
    return Boolean(map && map.loaded() && !map.isMoving())
  }, undefined, { timeout: 20_000 })
  await page.locator('.map-expand').first().click()
  await page.waitForTimeout(800)
  const zoom = () => page.evaluate(() => (document.querySelector('.map-canvas') as HTMLElement & { __map: ViewMap }).__map.getZoom())
  const before = await zoom()
  // District row: fits its outline, opens its camera list, stays on the page.
  const district = page.locator('.map-side-row[aria-expanded]').first()
  await district.click()
  await expect(district).toHaveAttribute('aria-expanded', 'true')
  await page.waitForTimeout(1200)
  expect(await zoom()).toBeGreaterThan(before)
  await expect(page).toHaveURL(/queue=data_gap/)
  await expect(page.locator('.map-side-inside')).toBeVisible()
  // A camera row zooms in further and shows its card with the action button.
  await page.locator('.map-side-search input').fill('CAM-395')
  await page.locator('.map-side-row', { hasText: 'CAM-395' }).first().click()
  await page.waitForTimeout(1200)
  // A moderate zoom (14): the camera's neighbours and street names stay in view (was street level, 15.5).
  expect(await zoom()).toBeGreaterThanOrEqual(13.9)
  await expect(page.locator('.place-card')).toContainText('CAM-395')
  await expect(page.locator('.place-card').getByRole('button', { name: 'Open camera page' })).toBeVisible()
  await expect(page).toHaveURL(/queue=data_gap/)
})

test('Trust map: a dot click selects and zooms; only the card button opens the camera', async ({ page }) => {
  await open(page, '/trust')
  await page.waitForFunction(() => {
    const map = (document.querySelector('.map-canvas') as (HTMLElement & { __map?: ViewMap }) | null)?.__map
    return Boolean(map && map.loaded() && !map.isMoving())
  }, undefined, { timeout: 20_000 })
  await page.locator('.map-expand').first().click()
  await page.locator('.map-side-search input').fill('CAM-32')
  await page.locator('.map-side-row', { hasText: 'CAM-32' }).first().click()
  await expect(page).toHaveURL(/#\/trust$|#\/trust\?/)
  await page.locator('.place-card').getByRole('button', { name: 'Open camera page' }).click()
  await expect(page).toHaveURL(/#\/trust\/.+\/32/)
})


test('Maps: a hover card near the edge opens inward and is never cut off; the key shows it can open', async ({ page }) => {
  for (const hash of ['/atlas?queue=check_camera', '/trust']) {
    await open(page, hash)
    await page.waitForFunction(() => {
      const map = (document.querySelector('.map-canvas') as (HTMLElement & { __map?: ViewMap }) | null)?.__map
      return Boolean(map && map.loaded() && !map.isMoving())
    }, undefined, { timeout: 20_000 })
    await page.waitForTimeout(800)
    // The camera dot lowest on the map (worst case for a card that opens downwards).
    const target = await page.evaluate(() => {
      const holder = document.querySelector('.map-canvas') as HTMLElement & { __map: { queryRenderedFeatures: (o: { layers: string[] }) => Array<{ geometry: { coordinates: [number, number] } }>; project: (c: [number, number]) => { x: number; y: number } } }
      const map = holder.__map
      const box = holder.getBoundingClientRect()
      const points = map.queryRenderedFeatures({ layers: ['points'] }).map((feature) => map.project(feature.geometry.coordinates))
        .filter((point) => point.x > 20 && point.x < box.width - 20 && point.y > 20 && point.y < box.height - 30)
      points.sort((a, b) => b.y - a.y)
      return points[0] ? { x: box.left + points[0].x, y: box.top + points[0].y } : null
    })
    expect(target, 'a camera dot on the map').not.toBeNull()
    await page.mouse.move(target!.x, target!.y)
    const card = page.locator('.maplibregl-popup').first()
    await expect(card).toBeVisible()
    const cardBox = (await card.boundingBox())!
    const frameBox = (await page.locator('.map-frame').first().boundingBox())!
    expect(cardBox.y, `card top inside the map at ${hash}`).toBeGreaterThanOrEqual(frameBox.y - 1)
    expect(cardBox.y + cardBox.height, `card bottom inside the map at ${hash}`).toBeLessThanOrEqual(frameBox.y + frameBox.height + 1)
    await page.mouse.move(5, 5)
  }
  await expect(page.locator('.map-key-toggle svg')).toHaveCount(2)
})
