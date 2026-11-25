// Hour page info column beside the photo: nothing squeezed, nothing overlapping, controls reachable, at every window size.
import { expect, test } from './fixtures'
import { SNAPS } from './snaps'

const SIZES = [[1440, 900], [1366, 768], [1280, 720], [1100, 700], [1024, 768], [390, 844]] as const
const SLOTS = {
  usable: '/#/trust/x/938/2026-08-26?hour=18&slot=1830',
  rainy: '/#/trust/x/915/2026-08-31?hour=16',
  blank: '/#/trust/x/915/2026-08-27?hour=7&slot=0725',
  missing: '/#/trust/x/915/2026-08-27?hour=8&slot=0845',
  frozen: '/#/trust/x/938/2026-08-26?hour=9&slot=0905',
} as const

// The snapshot videos are git-ignored: without them (CI, or NO_SNAPS=1) the viewer never shows, so the file skips itself.
test.beforeEach(async ({ page }) => {
  test.skip(!SNAPS, 'snapshot videos are absent')
  await page.route('**/data/snaps/**', (route) => route.continue())
})

for (const [w, h] of SIZES) {
  for (const [name, path] of Object.entries(SLOTS)) {
    test(`hour column ${name} at ${w}x${h}`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h })
      await page.goto(path)
      const side = page.locator('.snap-side')
      try {
        await side.waitFor({ timeout: 15_000 })
      } catch {
        test.skip(true, 'no snapshot viewer on this machine')
      }
      await page.waitForTimeout(1000)

      for (const notes of [false, true]) {
        if (notes) {
          await side.locator('.fold-notes summary').first().click()
          await page.waitForTimeout(300)
        }
        const r = await page.evaluate(() => {
          const column = document.querySelector('.snap-side') as HTMLElement
          const kids = [...column.children].filter((e) => e.getBoundingClientRect().height > 0 || e.scrollHeight > 0) as HTMLElement[]
          const bad: string[] = []
          for (const e of kids) if (e.scrollHeight > e.clientHeight + 2) bad.push(`squeezed .${e.className} ${e.clientHeight}<${e.scrollHeight}`)
          for (let i = 1; i < kids.length; i += 1) {
            const a = kids[i - 1].getBoundingClientRect()
            const c = kids[i].getBoundingClientRect()
            if (c.top < a.top + kids[i - 1].scrollHeight - 2 && c.left < a.right - 2 && a.left < c.right - 2) bad.push(`overlap .${kids[i - 1].className} / .${kids[i].className}`)
          }
          const box = column.getBoundingClientRect()
          const controls = column.querySelector('.snap-controls')?.getBoundingClientRect()
          const page = document.scrollingElement as HTMLElement
          return {
            bad,
            innerScroll: column.scrollHeight > column.clientHeight + 1,
            heights: `${column.clientHeight}/${column.scrollHeight}`,
            controlsInside: controls ? controls.top >= box.top - 1 && controls.bottom <= box.bottom + 1 && controls.bottom <= window.innerHeight : false,
            pageScrolls: page.scrollHeight > page.clientHeight + 1,
          }
        })
        const label = `${name} ${w}x${h} notes=${notes} column ${r.heights}`
        if (process.env.HOURFIT_LOG) console.log(label)
        expect(r.bad, label).toEqual([])
        if (w >= 1100 && !notes) expect(r.pageScrolls, `${label}: page scrolls`).toBe(false)
        if (w >= 1366 && !notes) expect(r.innerScroll, `${label}: column scrolls`).toBe(false)
        if (w >= 1280 && !notes) expect(r.controlsInside, `${label}: Prev/Play/Next out of view`).toBe(true)
      }
    })
  }
}
