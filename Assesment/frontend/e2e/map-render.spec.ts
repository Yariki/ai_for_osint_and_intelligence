import { expect, test } from '@playwright/test'

// Unlike the unit-test MapLibre mock, this exercises the real GeoJSON worker
// and renderer through the application's composable, with no API required.
for (const count of [1, 3]) {
  test(`${count} GeoJSON hosts render with a hover tooltip`, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text())
    })
    await page.route('**/map-render-test', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<div id="map" style="width:800px;height:600px"></div><output id="selected"></output>',
      }),
    )
    await page.route('**/tiles/**', (route) =>
      route.fulfill({
        contentType: 'image/png',
        body: Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGM4c+bMfwAIMANkhLK+mwAAAABJRU5ErkJggg==',
          'base64',
        ),
      }),
    )
    await page.goto('/map-render-test')
    await page.addStyleTag({ url: '/node_modules/maplibre-gl/dist/maplibre-gl.css' })
    await page.evaluate(async (count) => {
      // Vite serves the actual application module and its worker URL import.
      const modulePath = '/src/composables/useMap.ts'
      const { useMap } = (await import(/* @vite-ignore */ modulePath)) as typeof import('../src/composables/useMap')
      const map = useMap({
        onHost: (host) => { document.querySelector('output')!.textContent = host.address },
        onCluster: () => {},
      })
      map.setPoints(Array.from({ length: count }, (_, index) => ({
        address: `1.1.1.${index + 1}`, scan_id: 1, open_port_count: 1,
        longitude: 0, latitude: 0, accuracy_radius_km: null,
      })))
      await map.mount(document.getElementById('map')!, {
        url_template: `${location.origin}/tiles/{z}/{x}/{y}.png`, attribution: 'Test tiles',
      })
    }, count)

    const canvas = page.locator('canvas.maplibregl-canvas')
    const tooltip = page.locator('.maplibregl-popup-content')
    // fitBounds centres the hosts. Retry until the worker-built feature is rendered.
    await expect(async () => {
      await canvas.hover({ position: { x: 100, y: 100 } })
      await canvas.hover({ position: { x: 400, y: 300 } })
      await expect(tooltip).toHaveText(count === 1 ? '1.1.1.1' : '3 points', { timeout: 500 })
    }).toPass({ timeout: 15_000 })
    await expect(tooltip).toBeVisible()
    await canvas.hover({ position: { x: 100, y: 100 } })
    await expect(tooltip).toHaveCount(0)

    if (count === 1) {
      await canvas.click({ position: { x: 400, y: 300 } })
      await expect(page.locator('output')).toHaveText('1.1.1.1')
      await expect(tooltip).toHaveCount(0)
    }
    expect(errors).toEqual([])
  })
}
