// Full-screen photo on the Trust day / hour page: the day viewer (videos) and the hourly-photo fallback.
// NO_SNAPS=1 aborts every snapshot request (as CI does: snaps/ is git-ignored), so the fallback shows.
import { expect, test, type Page } from './fixtures'

const SNAPS = !process.env.NO_SNAPS
const USABLE = '/#/trust/x/938/2026-08-29?hour=15&slot=1530'
const BLANK = '/#/trust/x/915/2026-08-27?hour=7&slot=0725'

test.beforeEach(async ({ page }) => {
  if (!SNAPS) await page.route('**/data/snaps/**', (route) => route.abort())
})

const dialog = (page: Page) => page.getByRole('dialog', { name: /Full-screen photo/ })
const openButton = (page: Page) => page.getByRole('button', { name: 'View the photo full screen' })
const fullFigure = (page: Page) => dialog(page).locator(SNAPS ? '.snap-figure' : '.photo-full-figure')

async function ready(page: Page, url: string) {
  await page.goto(url)
  await expect(openButton(page)).toBeVisible()
  if (SNAPS) await expect(page.locator('.snap-figure video')).toBeVisible()
}

async function box(page: Page, selector: string) {
  const rect = await page.locator(selector).first().boundingBox()
  if (!rect) throw new Error(`no box for ${selector}`)
  return rect
}

test('opens by the button and closes by Esc, focus returns to the button', async ({ page }) => {
  await ready(page, USABLE)
  await openButton(page).click()
  await expect(dialog(page)).toBeVisible()
  await expect(dialog(page)).toHaveAttribute('aria-modal', 'true')
  expect(await page.evaluate(() => document.body.classList.contains('has-photo-full'))).toBe(true)
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]')))).toBe(true)
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toHaveCount(0)
  await expect(openButton(page)).toBeFocused()
  expect(await page.evaluate(() => document.body.classList.contains('has-photo-full'))).toBe(false)
})

test('F opens and closes; the close button closes; clicking the photo opens', async ({ page }) => {
  await ready(page, USABLE)
  await page.keyboard.press('f')
  await expect(dialog(page)).toBeVisible()
  await page.keyboard.press('f')
  await expect(dialog(page)).toHaveCount(0)
  await expect(openButton(page)).toBeFocused()
  await openButton(page).click({ position: { x: 40, y: 150 } })
  await expect(dialog(page)).toBeVisible()
  await dialog(page).getByRole('button', { name: /Close full screen/ }).click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(openButton(page)).toBeFocused()
})

test('F does not open while typing in a field', async ({ page }) => {
  await ready(page, USABLE)
  // The page has no text field of its own here, so one is added: typing in any field must never open it.
  await page.evaluate(() => { const field = document.createElement('input'); field.type = 'text'; field.id = 'probe'; document.body.appendChild(field) })
  await page.locator('#probe').click()
  await page.keyboard.type('ff')
  await expect(dialog(page)).toHaveCount(0)
})

test('browser Back closes it and stays on the page', async ({ page }) => {
  await ready(page, USABLE)
  const before = page.url()
  await openButton(page).click()
  await expect(dialog(page)).toBeVisible()
  await page.goBack()
  await expect(dialog(page)).toHaveCount(0)
  expect(page.url()).toBe(before)
  await expect(openButton(page)).toBeVisible()
  // Closing by Esc takes its history entry off again: Back then leaves the page as before (not a stuck entry).
  await openButton(page).click()
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toHaveCount(0)
  expect(await page.evaluate(() => (window.history.state as { photoFull?: boolean } | null)?.photoFull ?? false)).toBe(false)
  if (SNAPS) {
    // Back after stepping inside it: closes it and the page keeps the slot that was shown.
    await openButton(page).click()
    await page.keyboard.press('ArrowRight')
    await expect(dialog(page)).toContainText('15:40')
    await page.goBack()
    await expect(dialog(page)).toHaveCount(0)
    await expect(page).toHaveURL(/slot=1540/)
    await expect(page.locator('.snap-clock')).toHaveText('15:40')
    await page.keyboard.press('ArrowLeft')
    await expect(page.locator('.snap-clock')).toHaveText('15:30')
  }
})

test('focus stays inside while it is open', async ({ page }) => {
  await ready(page, USABLE)
  await page.keyboard.press('f')
  await expect(dialog(page)).toBeVisible()
  for (let index = 0; index < 14; index += 1) {
    await page.keyboard.press('Tab')
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]')))).toBe(true)
  }
  await page.keyboard.press('Shift+Tab')
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]')))).toBe(true)
})

test('Right steps exactly one and the page shows the same one after closing', async ({ page }) => {
  await ready(page, USABLE)
  await page.keyboard.press('f')
  await expect(dialog(page)).toBeVisible()
  if (SNAPS) {
    await expect(dialog(page)).toContainText('15:30')
    await page.keyboard.press('ArrowRight')
    await expect(page).toHaveURL(/slot=1540/)
    await expect(dialog(page)).toContainText('15:40')
    await page.waitForTimeout(300)
    await expect(page).toHaveURL(/slot=1540/)
    await page.keyboard.press('ArrowLeft')
    await expect(page).toHaveURL(/slot=1530/)
    await expect(dialog(page)).toContainText('15:30')
    await page.keyboard.press('ArrowLeft')
    await expect(page).toHaveURL(/slot=1520/)
    await page.waitForTimeout(300)
    await expect(page).toHaveURL(/slot=1520/)
    await dialog(page).getByRole('button', { name: 'Next: next slot' }).click()
    await expect(page).toHaveURL(/slot=1530/)
    await expect(dialog(page)).toContainText('15:30')
    await page.keyboard.press('ArrowRight')
    await expect(dialog(page)).toContainText('15:40')
    await page.keyboard.press('f')
    await expect(dialog(page)).toHaveCount(0)
    await expect(page).toHaveURL(/slot=1540/)
    await expect(page.locator('.snap-clock')).toHaveText('15:40')
  } else {
    await expect(dialog(page)).toContainText('15:')
    await expect(dialog(page).getByRole('button', { name: 'Play' })).toHaveCount(0)
    await page.keyboard.press('ArrowRight')
    await expect(dialog(page)).toContainText('16:')
    await page.waitForTimeout(300)
    await expect(dialog(page)).toContainText('16:')
    await dialog(page).getByRole('button', { name: 'Prev hour' }).click()
    await expect(dialog(page)).toContainText('15:')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('f')
    await expect(dialog(page)).toHaveCount(0)
    await expect(page.locator('.photo-thumb.is-selected .thumb-hour')).toHaveText('16')
  }
})

test('Space plays and pauses the day (videos only)', async ({ page }) => {
  test.skip(!SNAPS, 'play needs the day videos')
  await ready(page, USABLE)
  await page.keyboard.press('f')
  await expect(dialog(page)).toBeVisible()
  await page.keyboard.press(' ')
  await expect(dialog(page).getByRole('button', { name: 'Pause' })).toBeVisible()
  await expect(page).not.toHaveURL(/slot=1530/)
  await page.keyboard.press(' ')
  await expect(dialog(page).getByRole('button', { name: 'Play' })).toBeVisible()
  const url = page.url()
  await page.waitForTimeout(700)
  expect(page.url()).toBe(url)
})

test('AI boxes toggle (videos only)', async ({ page }) => {
  test.skip(!SNAPS, 'baked-in boxes in the hourly photo cannot be toggled')
  await ready(page, USABLE)
  await page.keyboard.press('f')
  const toggle = dialog(page).getByLabel('AI boxes')
  await expect(toggle).toBeChecked()
  await expect(dialog(page).locator('.snap-boxes rect').first()).toBeVisible()
  await toggle.uncheck()
  await expect(dialog(page).locator('.snap-boxes')).toHaveCount(0)
  await toggle.check()
  await expect(dialog(page).locator('.snap-boxes rect').first()).toBeVisible()
})

test('a blank slot says so in full screen', async ({ page }) => {
  await page.goto(BLANK)
  await expect(page.locator('.photo-card, .photo-strip').first()).toBeVisible()
  await page.keyboard.press('f')
  await expect(dialog(page)).toBeVisible()
  if (SNAPS) {
    await expect(dialog(page)).toContainText('07:25')
    await expect(dialog(page)).toContainText('Not usable')
    await expect(dialog(page)).toContainText(/Blank image|Missing/)
    await expect(dialog(page).locator('.snap-missing, .snap-alert-bar').first()).toBeVisible()
  } else {
    await expect(dialog(page)).toContainText('No photo')
    await expect(dialog(page)).toContainText('Not available, not zero vehicles')
  }
})

test('the bar keeps the AI count with motorcycles and a colour key while boxes show', async ({ page }) => {
  await ready(page, USABLE)
  await page.keyboard.press('f')
  const bar = dialog(page).locator('.photo-full-bar')
  const key = bar.getByRole('list', { name: 'Box colours' })
  if (SNAPS) {
    await expect(bar).toContainText('AI: 5 vehicles (0 motorcycles)')
    await expect(bar.locator('.tag-ai')).toBeVisible()
    await expect(key.locator('li')).toHaveText(['Car', 'Motorcycle', 'Bus', 'Truck', 'Person'])
    // Same swatch colours as the day viewer's own legend.
    const own = await page.locator('.snap-legend .snap-swatch').evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).borderTopColor))
    const inBar = await key.locator('.snap-swatch').evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).borderTopColor))
    expect(inBar).toEqual(own)
    const strip = await key.boundingBox()
    expect(strip!.height).toBeLessThan(40)
    await dialog(page).getByLabel('AI boxes').uncheck()
    await expect(key).toHaveCount(0)
    await dialog(page).getByLabel('AI boxes').check()
    await expect(key).toBeVisible()
  } else {
    await expect(bar).toContainText(/AI: \d+ vehicles? · \d+ motorcycles?/)
    await expect(bar.locator('.tag-ai')).toBeVisible()
    await expect(key.locator('li')).toHaveText(['Car', 'Motorcycle', 'Bus', 'Truck', 'Person'])
  }
})

test('the colour key follows the boxes switch, also on a blank slot (no blink while playing)', async ({ page }) => {
  await page.goto(BLANK)
  await expect(page.locator('.photo-card, .photo-strip').first()).toBeVisible()
  await page.keyboard.press('f')
  await expect(dialog(page)).toBeVisible()
  await expect(dialog(page).getByRole('list', { name: 'Box colours' })).toHaveCount(SNAPS ? 1 : 0)
})

for (const size of [{ width: 1440, height: 900 }, { width: 1366, height: 768 }, { width: 1024, height: 768 }, { width: 390, height: 844 }]) {
  test(`the photo fits the window at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size)
    await ready(page, USABLE)
    await page.keyboard.press('f')
    await expect(dialog(page)).toBeVisible()
    const rect = await box(page, SNAPS ? '[role="dialog"] .snap-figure' : '[role="dialog"] .photo-full-figure')
    expect(rect.x).toBeGreaterThanOrEqual(-0.5)
    expect(rect.y).toBeGreaterThanOrEqual(-0.5)
    expect(rect.x + rect.width).toBeLessThanOrEqual(size.width + 0.5)
    expect(rect.y + rect.height).toBeLessThanOrEqual(size.height + 0.5)
    expect(Math.abs(rect.width / rect.height - 352 / 288)).toBeLessThan(0.02)
    // Larger than the small page photo, and as large as the window allows on one axis.
    expect(rect.width).toBeGreaterThan(Math.min(size.width, 352) - 1)
    const bar = await box(page, '[role="dialog"] .photo-full-bar')
    expect(bar.y + bar.height).toBeLessThanOrEqual(size.height + 0.5)
    expect(rect.y + rect.height).toBeLessThanOrEqual(bar.y + 0.5)
    const widthLimited = Math.abs(rect.width - size.width) < 1.5
    const heightLimited = rect.height >= bar.y - 1.5
    expect(widthLimited || heightLimited).toBe(true)
  })

  test(`fallback view (no browser full screen) also fits at ${size.width}x${size.height}`, async ({ page }) => {
    await page.addInitScript(() => { (Element.prototype as unknown as { requestFullscreen?: unknown }).requestFullscreen = undefined })
    await page.setViewportSize(size)
    await ready(page, USABLE)
    await page.keyboard.press('f')
    await expect(dialog(page)).toBeVisible()
    const shell = await box(page, '[role="dialog"]')
    expect(shell.x).toBeCloseTo(0, 0)
    expect(shell.y).toBeCloseTo(0, 0)
    expect(Math.round(shell.width)).toBe(size.width)
    expect(Math.round(shell.height)).toBe(size.height)
    const rect = await box(page, SNAPS ? '[role="dialog"] .snap-figure' : '[role="dialog"] .photo-full-figure')
    expect(rect.x + rect.width).toBeLessThanOrEqual(size.width + 0.5)
    expect(rect.y + rect.height).toBeLessThanOrEqual(size.height + 0.5)
    expect(Math.abs(rect.width / rect.height - 352 / 288)).toBeLessThan(0.02)
    await page.keyboard.press('Escape')
    await expect(dialog(page)).toHaveCount(0)
  })
}

test('an AI box sits at the same place on the photo in and out of full screen (videos only)', async ({ page }) => {
  test.skip(!SNAPS, 'boxes are drawn over the video')
  await ready(page, USABLE)
  const relative = async (scope: string) => {
    const rect = page.locator(`${scope} .snap-boxes rect`).first()
    await expect(rect).toBeVisible()
    const inner = await rect.boundingBox()
    const outer = await page.locator(`${scope} .snap-figure`).first().boundingBox()
    if (!inner || !outer) throw new Error('no box')
    return [(inner.x - outer.x) / outer.width, (inner.y - outer.y) / outer.height, inner.width / outer.width, inner.height / outer.height]
  }
  const normal = await relative('.snap-viewer')
  await page.keyboard.press('f')
  await expect(dialog(page)).toBeVisible()
  const full = await relative('[role="dialog"]')
  normal.forEach((value, index) => expect(Math.abs(value - full[index])).toBeLessThan(0.012))
})

test('the hour page has no page scroll and shows the whole photo at 1440x900, button included', async ({ page }) => {
  await ready(page, USABLE)
  const metrics = await page.evaluate(() => {
    const root = document.scrollingElement!
    return { scroll: root.scrollHeight - window.innerHeight, bodyScroll: document.body.scrollHeight - window.innerHeight }
  })
  if (SNAPS) {
    expect(metrics.scroll).toBeLessThanOrEqual(1)
    const photo = await box(page, '.snap-figure')
    expect(photo.y + photo.height).toBeLessThanOrEqual(900)
  }
  // The whole photo is the button; its corner icon only shows on hover or keyboard focus.
  const button = await box(page, '.photo-full-btn')
  const photo = await box(page, SNAPS ? '.snap-figure' : '.photo-figure img')
  for (const side of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(button[side] - photo[side])).toBeLessThanOrEqual(3)
  const icon = page.locator('.photo-full-icon')
  await page.mouse.move(5, 5)
  await expect(icon).toHaveCSS('opacity', '0')
  await openButton(page).hover()
  await expect(icon).toHaveCSS('opacity', '1')
  const corner = await box(page, '.photo-full-icon')
  expect(corner.width).toBeGreaterThanOrEqual(32)
  expect(corner.x + corner.width).toBeLessThanOrEqual(photo.x + photo.width + 0.5)
  expect(corner.y).toBeGreaterThanOrEqual(photo.y)
  await page.mouse.move(5, 5)
  // Opening and closing leaves the page as it was.
  await page.keyboard.press('f')
  await page.keyboard.press('f')
  await expect(dialog(page)).toHaveCount(0)
  const after = await page.evaluate(() => document.scrollingElement!.scrollHeight - window.innerHeight)
  expect(after).toBe(metrics.scroll)
})

test('one video per day: opening, stepping and closing never load or add a second one (videos only)', async ({ page }) => {
  test.skip(!SNAPS, 'no videos in this run')
  const urls: string[] = []
  page.on('request', (request) => { if (/\/snaps\/.*\.(mp4|webm)/.test(request.url())) urls.push(request.url()) })
  await ready(page, USABLE)
  await expect(page.locator('.snap-figure video')).toHaveCount(1)
  await page.waitForTimeout(500)
  const loaded = urls.length
  await page.keyboard.press('f')
  await expect(dialog(page)).toBeVisible()
  await expect(page.locator('video')).toHaveCount(1)
  await page.keyboard.press('ArrowRight')
  await expect(page).toHaveURL(/slot=1540/)
  await page.keyboard.press('f')
  await expect(dialog(page)).toHaveCount(0)
  await expect(page.locator('video')).toHaveCount(1)
  await page.waitForTimeout(300)
  expect(new Set(urls).size).toBe(1)
  expect(urls.length).toBe(loaded)
  // The video keeps its seek position through open and close (it still shows the slot's frame).
  const time = await page.evaluate(() => (document.querySelector('video') as HTMLVideoElement).currentTime)
  expect(time).toBeGreaterThan(0)
})

for (const size of [{ width: 1440, height: 900 }, { width: 1024, height: 768 }, { width: 390, height: 844 }]) {
  for (const path of [USABLE, BLANK]) {
    test(`playing in full screen keeps the key, photo and bar still at ${size.width} (${path === BLANK ? 'bad slots' : 'usable'})`, async ({ page }) => {
      test.skip(!SNAPS, 'the fallback has no Play')
      await page.setViewportSize(size)
      await ready(page, path)
      await openButton(page).click()
      await expect(dialog(page)).toBeVisible()
      await expect(page.locator('.photo-full-key')).toBeVisible()
      await page.waitForTimeout(600)
      await dialog(page).getByRole('button', { name: 'Play' }).click()
      const seen = await page.evaluate(async () => {
        const places: Record<string, Set<string>> = { key: new Set(), photo: new Set(), bar: new Set() }
        const clocks = new Set<string>()
        const rect = (selector: string) => {
          const r = document.querySelector(selector)?.getBoundingClientRect()
          return r ? `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)},${Math.round(r.height)}` : 'none'
        }
        const start = performance.now()
        while (performance.now() - start < 4000) {
          places.key.add(rect('.photo-full-key'))
          places.photo.add(rect('.snap-figure'))
          places.bar.add(rect('.photo-full-bar'))
          clocks.add(document.querySelector('.photo-full-fact.num')?.textContent ?? '')
          await new Promise((done) => requestAnimationFrame(done))
        }
        return { key: [...places.key], photo: [...places.photo], bar: [...places.bar], steps: clocks.size }
      })
      expect(seen.steps).toBeGreaterThan(3)
      expect(seen.key).toHaveLength(1)
      expect(seen.key[0]).not.toBe('none')
      expect(seen.photo).toHaveLength(1)
      expect(seen.bar).toHaveLength(1)
    })
  }
}

test('Escape on an open tip closes the tip only; a second Escape closes full screen', async ({ page }) => {
  await ready(page, USABLE)
  await openButton(page).click()
  const info = dialog(page).getByRole('button', { name: 'About this rain reading' })
  await info.focus()
  await expect(dialog(page).getByRole('tooltip')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog(page).getByRole('tooltip')).toHaveCount(0)
  await expect(dialog(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toHaveCount(0)
})

test('Play and Pause take the same room, so the other buttons stay put', async ({ page }) => {
  test.skip(!SNAPS, 'the fallback has no Play')
  await ready(page, USABLE)
  await openButton(page).click()
  const next = dialog(page).getByRole('button', { name: /^Next/ })
  const before = (await next.boundingBox())!
  await dialog(page).getByRole('button', { name: 'Play' }).click()
  await expect(dialog(page).getByRole('button', { name: 'Pause' })).toBeVisible()
  expect((await next.boundingBox())!.x).toBe(before.x)
})

test('Escape also closes a tip opened by hover before it closes full screen', async ({ page }) => {
  await ready(page, USABLE)
  await openButton(page).click()
  await dialog(page).getByRole('button', { name: 'About this rain reading' }).hover()
  await expect(dialog(page).getByRole('tooltip')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog(page).getByRole('tooltip')).toHaveCount(0)
  await expect(dialog(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toHaveCount(0)
})
