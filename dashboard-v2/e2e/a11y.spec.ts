// Accessibility: axe-core on every main page (WCAG 2.1 A/AA rules). Serious and critical problems fail.
import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

const PAGES = [
  ['Overview', '/'],
  ['Trust city', '/trust'],
  ['Trust camera', '/trust/x/395'],
  ['Trust day', '/trust/x/395/2026-08-28?hour=16'],
  ['Validation', '/validation'],
  ['Validation classes', '/validation?view=classes'],
  ['Atlas', '/atlas?queue=check_camera'],
  ['Atlas crash list', '/atlas?queue=data_gap'],
  ['Pipeline', '/pipeline'],
] as const

for (const [name, hash] of PAGES) {
  test(`a11y: ${name}`, async ({ page }) => {
    await page.goto(`/#${hash}`)
    await expect(page.locator('h1').first()).toBeVisible()
    await page.waitForTimeout(1500)
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      // The basemap canvas and its attribution are third-party (MapLibre / OpenFreeMap).
      .exclude('.maplibregl-canvas-container')
      .exclude('.maplibregl-ctrl-attrib')
      .analyze()
    const bad = results.violations.filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    const summary = bad.map((violation) => `${violation.id} (${violation.impact}, ${violation.nodes.length}): ${violation.help} :: ${violation.nodes.slice(0, 3).map((node) => node.target.join(' ')).join(' | ')}`)
    expect(summary, summary.join('\n')).toEqual([])
  })
}
