import { expect, test } from './fixtures'

const missingCases = [
  ['findings.json', '/validation', /Validation findings \(findings.json\): not available/],
  ['atlas.json', '/atlas', /The work-queue file \(atlas.json\) is not available/],
  ['cameras.json', '/trust', /Camera list \(cameras.json\): not available/],
  ['cameras.json', '/', /Not checked: cameras.json could not be loaded/],
] as const

for (const [file, path, message] of missingCases) {
  test(`Missing ${file} on ${path} shows an unavailable state`, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.route(`**/data/${file}`, (route) => route.fulfill({ status: 404 }))
    await page.goto(`/#${path}`)
    await expect(page.getByText(message)).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Something went wrong' })).toHaveCount(0)
    expect(errors).toEqual([])
  })
}

test('Exploratory street-types renders its results', async ({ page }) => {
  await page.goto('/#/validation/exploratory/street-types')
  await expect(page.getByRole('heading', { name: "Street types from the AI's daytime mix" })).toBeVisible()
  await expect(page.locator('.type-row').first()).toBeVisible()
})

test('the Compare by road class view is gone: its old link opens the people-checked road rows', async ({ page }) => {
  await page.goto('/#/validation/exploratory/road-class')
  await expect(page).toHaveURL(/#\/validation\/band\/day\/road$/)
  await expect(page.getByRole('heading', { name: 'By road class' })).toBeVisible()
  await page.goto('/#/validation')
  await expect(page.locator('.next-card-explore')).toContainText('Street types')
  await expect(page.getByText('road classes')).toHaveCount(0)
})

const unknownLinks = [
  ['/nope', 'This page is not part of the dashboard.', 'Back to the overview', '/'],
  ['/trust/zzz', 'No district “zzz” in this data.', 'All cameras', '/trust'],
  ['/validation/band/zzz', 'This Validation page does not exist.', 'Back to Validation', '/validation'],
  ['/trust/x/915/2026-02-30', '“2026-02-30” is not a valid date.', 'All cameras', '/trust'],
  ['/trust/x/915/2026-8-28', '“2026-8-28” is not a valid date.', 'All cameras', '/trust'],
  ['/atlas?queue=zzz&item=999', 'This Atlas list or item is not in this data.', 'Back to Atlas', '/atlas'],
  ['/atlas?queue=check_camera&item=zzz', 'This Atlas list or item is not in this data.', 'Back to Atlas', '/atlas'],
] as const

for (const [path, message, back, target] of unknownLinks) {
  test(`Unknown link ${path} has a way back`, async ({ page }) => {
    await page.goto(`/#${path}`)
    await expect(page.getByRole('heading', { name: 'Not found', exact: true })).toBeVisible()
    await expect(page.getByText(message)).toBeVisible()
    await page.getByRole('link', { name: back, exact: true }).click()
    await expect(page).toHaveURL(`/#${target}`)
  })
}

test('Trust day keeps the selected snapshot on reload and replaces history entries', async ({ page }) => {
  const date = '2026-08-28'
  const response = await page.request.get('/data/frame_quality.json')
  expect(response.ok()).toBe(true)
  const quality: Array<{ camera_id: string; ts: string; status: string }> = await response.json()
  const slots = quality.filter((row) => row.camera_id === '395' && row.ts.startsWith(date)).map(({ ts, status }, frame) => ({
    ts, status, frame: status === 'missing' ? null : frame, boxes: null, ai_vehicles: null, ai_motorcycles: null,
  }))
  // Only selection is under test. Local and CI runs use the same index without requiring optional video files.
  const video = `snaps/395/${date}.mp4`
  await page.route(`**/data/snaps/395/${date}.json`, (route) => route.fulfill({
    json: { video, fps: 1, width: 352, height: 288, box_scale: 1000, classes: [], slots },
  }))
  await page.route(`**/data/${video}`, (route) => route.fulfill({ status: 204 }))

  await page.goto('/#/trust/x/395')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('CAM-395')
  const cameraUrl = page.url()
  await page.locator('.heat-grid .heat-cells').nth(3).locator('.heat-cell').nth(10).click()
  await expect(page).toHaveURL(/395\/2026-08-28\?hour=16$/)
  await expect(page.locator('.slot-hour.is-highlight')).toHaveCount(1)

  const strip = page.getByRole('listbox', { name: /10-minute slots/ })
  const clock = page.locator('.snap-clock')
  const caption = page.locator('#day-strip .cell-detail')
  await expect(clock).toHaveText(/16:\d\d/)
  await expect(page.locator('.snap-viewer video')).toHaveAccessibleDescription(/slot/)
  const before = await clock.innerText()
  const initialCaption = await caption.innerText()
  expect(initialCaption).toMatch(/^Photo below: /)
  await strip.focus()
  await expect(caption).toHaveText(initialCaption)
  await strip.press('ArrowRight')
  await expect(clock).not.toHaveText(before)
  const selected = await clock.innerText()
  await expect(caption).toHaveText(/^Photo below: /)
  await expect(page).toHaveURL(new RegExp(`hour=16&slot=${selected.replace(':', '')}$`))

  await page.reload()
  await expect(clock).toHaveText(selected)
  await expect(page.locator('.slot-hour.is-highlight')).toHaveCount(1)
  await page.getByRole('button', { name: 'Next: next slot' }).click()
  await expect(clock).not.toHaveText(selected)
  const next = await clock.innerText()
  await expect(page).toHaveURL(new RegExp(`hour=16&slot=${next.replace(':', '')}$`))
  await page.goBack()
  await expect(page).toHaveURL(cameraUrl)
})

test('Trust day with an hour opened fits 1440x900: no scroll, the whole photo visible', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const date = '2026-08-28'
  const response = await page.request.get('/data/frame_quality.json')
  const quality: Array<{ camera_id: string; ts: string; status: string }> = await response.json()
  const slots = quality.filter((row) => row.camera_id === '395' && row.ts.startsWith(date)).map(({ ts, status }, frame) => ({
    ts, status, frame: status === 'missing' ? null : frame, boxes: null, ai_vehicles: null, ai_motorcycles: null,
  }))
  const video = `snaps/395/${date}.mp4`
  await page.route(`**/data/snaps/395/${date}.json`, (route) => route.fulfill({
    json: { video, fps: 1, width: 352, height: 288, box_scale: 1000, classes: [], slots },
  }))
  await page.route(`**/data/${video}`, (route) => route.fulfill({ status: 204 }))
  await page.goto(`/#/trust/x/395/${date}?hour=16`)
  await expect(page.locator('.snap-figure')).toBeVisible()
  await page.waitForTimeout(500)
  const fit = await page.evaluate(() => {
    const doc = document.documentElement
    const scrollers = [...document.querySelectorAll('*')].filter((el) => el.scrollHeight > el.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(el).overflowY)).map((el) => el.className)
    const box = document.querySelector('.snap-figure')!.getBoundingClientRect()
    return { docScroll: doc.scrollHeight - doc.clientHeight, scrollers, top: box.top, right: box.right, bottom: box.bottom, ratio: box.width / box.height, vh: innerHeight, vw: innerWidth }
  })
  expect(fit.docScroll).toBeLessThanOrEqual(0)
  expect(fit.scrollers).toEqual([])
  expect(fit.top).toBeGreaterThanOrEqual(0)
  expect(fit.bottom).toBeLessThanOrEqual(fit.vh)
  expect(fit.right).toBeLessThanOrEqual(fit.vw)
  expect(fit.ratio).toBeCloseTo(352 / 288, 1)
})

test('Overview and Pipeline say the same number of outside sources', async ({ page }) => {
  await page.goto('/#/pipeline')
  const line = await page.getByText(/\d+ outside sources to/).first().innerText()
  const count = /(\d+) outside sources/.exec(line)![1]
  await page.goto('/#/?view=breakdowns')
  await expect(page.getByText(`From the camera images and ${count} outside datasets.`)).toBeVisible()
})
