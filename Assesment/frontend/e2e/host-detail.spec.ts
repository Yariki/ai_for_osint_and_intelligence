import { expect, type Locator, type Page, test } from '@playwright/test'

import { CONFIG, hostDetail, hostRow, scan } from '../src/test-fixtures'

const ADDRESS = '2001:db8::1'
const ROWS = 150
const detail = hostDetail(ADDRESS, {
  evidence: Array.from({ length: ROWS }, (_, index) => ({
    probe: `tcp:${index + 1}`, at: '2026-11-15T10:00:00Z', rtt_ms: 1.5,
  })),
  open_ports: Array.from({ length: ROWS }, (_, index) => ({
    port: index + 1, nominal_service: index === 79 ? 'http' : null,
  })),
  timeline: Array.from({ length: ROWS }, (_, index) => ({
    scan_id: index + 1, state: 'completed', reachable: true,
    started_at: '2026-11-15T10:00:00Z', finished_at: '2026-11-15T10:00:01Z',
    open_ports: [80], opened: [], closed: [],
  })),
})

async function openHost(page: Page): Promise<Locator> {
  await page.route('**/api/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '')
    const replies: Record<string, unknown> = {
      '/setup': { setup_required: false },
      '/session': { username: 'analyst', expires_at: '2099-11-17T12:00:00Z' },
      '/config': CONFIG,
      '/projects/1/scans': { items: [scan(7, { state: 'completed' })], total: 1 },
      '/scans/7': scan(7, { state: 'completed' }),
      '/scans/7/hosts': { items: [hostRow(ADDRESS, ROWS)], total: 1 },
      '/scans/7/map-points': { located: [], unlocated: [] },
      [`/scans/7/hosts/${ADDRESS}`]: detail,
      '/projects/1/traceroutes': { items: [], total: 0 },
      '/alerts': { items: [], total: 0 },
    }
    if (path === '/events') {
      return route.fulfill({ contentType: 'text/event-stream', body: ': idle\n\n' })
    }
    const body = replies[decodeURIComponent(path)]
    return route.fulfill({
      status: body === undefined ? 404 : 200,
      contentType: 'application/json', body: JSON.stringify(body ?? {}),
    })
  })
  await page.goto('/projects/1/workspace')
  await page.locator('[data-test="host-row"]').click()
  const panel = page.locator('[data-test="host-detail"]')
  await expect(panel).toBeVisible()
  return panel
}

async function chooseTab(panel: Locator, name: string): Promise<Locator> {
  const tab = panel.getByRole('tab', { name, exact: true })
  await tab.click()
  await expect(tab).toHaveAttribute('aria-selected', 'true')
  const content = panel.getByRole('tabpanel', { name, exact: true })
  await expect(content).toBeVisible()
  await expect(panel.getByRole('tabpanel')).toHaveCount(1)
  return content
}

for (const viewport of [{ width: 1600, height: 1000 }, { width: 390, height: 844 }]) {
  test(`large host tables scroll within the panel at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport)
    const panel = await openHost(page)
    const panelHeight = await panel.evaluate((element) => element.getBoundingClientRect().height)
    expect(panelHeight).toBeLessThan(viewport.height)
    const documentHeight = await page.evaluate(() => document.documentElement.scrollHeight)

    for (const name of ['Reachability evidence', 'Open ports', 'Across scans']) {
      const content = await chooseTab(panel, name)
      const table = content.locator('.v-table__wrapper')
      await expect(table.locator('tbody tr')).toHaveCount(ROWS)
      const dimensions = await table.evaluate((element) => ({
        height: element.clientHeight, contentHeight: element.scrollHeight,
      }))
      expect(dimensions.height).toBeGreaterThan(50)
      expect(dimensions.contentHeight).toBeGreaterThan(dimensions.height)
      const headerTop = await table.locator('thead').evaluate((element) => element.getBoundingClientRect().top)
      const pageTop = await page.evaluate(() => window.scrollY)
      await table.evaluate((element) => { element.scrollTop = element.scrollHeight })
      await expect.poll(() => table.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
      expect(await table.locator('thead').evaluate((element) => element.getBoundingClientRect().top))
        .toBeCloseTo(headerTop, 0)
      expect(await page.evaluate(() => window.scrollY)).toBe(pageTop)
      expect(await panel.evaluate((element) => element.getBoundingClientRect().height)).toBeCloseTo(panelHeight, 0)
      expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(documentHeight)
      await expect(panel.getByRole('button', { name: 'Close', exact: true })).toBeInViewport()
    }

    // A shorter viewport recalculates the bound; the current table still scrolls.
    await page.setViewportSize({ width: viewport.width, height: 600 })
    await expect.poll(() => panel.evaluate((element) => element.getBoundingClientRect().height)).toBeLessThan(600)
    const currentTable = panel.getByRole('tabpanel').locator('.v-table__wrapper')
    expect(await currentTable.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true)

    // Embedding the panel in a shorter container must also constrain it.
    await panel.evaluate((element) => { element.parentElement!.style.height = '300px' })
    await expect.poll(() => panel.evaluate((element) => element.getBoundingClientRect().height)).toBeLessThanOrEqual(300)
    await panel.getByRole('button', { name: 'Close', exact: true }).click()
    await expect(panel).toHaveCount(0)
  })
}

test('tab changes preserve notes and all host sections remain reachable', async ({ page }) => {
  const panel = await openHost(page)
  await chooseTab(panel, 'Tags and notes')
  const notes = panel.locator('[data-test="annotations-notes"] textarea').first()
  await notes.fill('Unsaved investigation note')
  for (const name of ['Registration and location', 'Reverse DNS', 'Device type', 'Traceroutes']) {
    await chooseTab(panel, name)
  }
  await chooseTab(panel, 'Tags and notes')
  await expect(notes).toHaveValue('Unsaved investigation note')
  const ports = await chooseTab(panel, 'Open ports')
  await expect(ports.getByRole('link')).toHaveAttribute('href', `http://[${ADDRESS}]:80`)

  await panel.getByRole('tab', { name: 'Reachability evidence', exact: true }).focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await expect(panel.getByRole('tab', { name: 'Open ports', exact: true })).toHaveAttribute('aria-selected', 'true')
})
