import { test as base } from '@playwright/test'

export { expect } from '@playwright/test'

// Keep the real MapLibre canvas and app layers, with an offline background for browser tests.
export const test = base.extend({
  page: async ({ page }, use) => {
    await page.route('https://tiles.openfreemap.org/**', (route) => {
      if (new URL(route.request().url()).pathname !== '/styles/positron') return route.abort()
      return route.fulfill({
        headers: { 'access-control-allow-origin': '*' },
        json: {
          version: 8,
          sources: {},
          layers: [{ id: 'base', type: 'background', paint: { 'background-color': '#f5f5f5' } }],
        },
      })
    })
    await use(page)
  },
})
