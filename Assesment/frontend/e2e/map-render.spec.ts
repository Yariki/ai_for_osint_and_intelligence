import { expect, test } from '@playwright/test'

// Unlike the unit-test MapLibre mock, this exercises the real GeoJSON worker
// and renderer through the application's composable, with no API required.
test('a GeoJSON host renders and can be selected', async ({ page }) => {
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
  await page.evaluate(async () => {
    // Vite serves the actual application module and its worker URL import.
    const modulePath = '/src/composables/useMap.ts'
    const { useMap } = (await import(/* @vite-ignore */ modulePath)) as typeof import('../src/composables/useMap')
    const map = useMap({
      onHost: (host) => { document.querySelector('output')!.textContent = host.address },
      onCluster: () => {},
    })
    map.setPoints([{
      address: '1.1.1.1', scan_id: 1, open_port_count: 1,
      longitude: 0, latitude: 0, accuracy_radius_km: null,
    }])
    await map.mount(document.getElementById('map')!, {
      url_template: `${location.origin}/tiles/{z}/{x}/{y}.png`, attribution: 'Test tiles',
    })
  })

  const canvas = page.locator('canvas.maplibregl-canvas')
  // fitBounds centres the single host. Retry until its worker-built feature
  // is rendered and hit testing can select it, rather than trusting a count.
  await expect(async () => {
    await canvas.click({ position: { x: 400, y: 300 } })
    await expect(page.locator('output')).toHaveText('1.1.1.1', { timeout: 500 })
  }).toPass({ timeout: 15_000 })
  expect(errors).toEqual([])
})
