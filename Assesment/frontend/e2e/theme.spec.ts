import { expect, test, type Page } from '@playwright/test'

async function openLogin(page: Page): Promise<void> {
  await page.route('**/api/v1/**', (route) => {
    const setup = new URL(route.request().url()).pathname.endsWith('/setup')
    return route.fulfill({
      status: setup ? 200 : 401,
      contentType: 'application/json',
      body: JSON.stringify(setup
        ? { setup_required: false }
        : { error: { code: 'not_authenticated', message: 'Sign in.', details: [] } }),
    })
  })
  await page.goto('/login')
  await expect(page.locator('[data-test="theme-menu"]')).toBeVisible()
}

async function chooseTheme(page: Page, theme: 'light' | 'dark' | 'system'): Promise<void> {
  await page.locator('[data-test="theme-menu"]').click()
  await page.locator(`[data-test="theme-${theme}"]`).click()
}

test('follows the system until a theme is chosen, then remembers the choice', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await openLogin(page)
  const app = page.locator('.v-application')
  await expect(app).toHaveClass(/v-theme--dark/)
  await expect(page.locator('[data-test="theme-menu"]')).toHaveAttribute('aria-label', 'Color theme: System')

  await page.emulateMedia({ colorScheme: 'light' })
  await expect(app).toHaveClass(/v-theme--light/)

  await chooseTheme(page, 'dark')
  await expect(app).toHaveClass(/v-theme--dark/)
  await page.reload()
  await expect(app).toHaveClass(/v-theme--dark/)
  await expect(page.locator('[data-test="theme-menu"]')).toHaveAttribute('aria-label', 'Color theme: Dark')

  await chooseTheme(page, 'light')
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.reload()
  await expect(app).toHaveClass(/v-theme--light/)
  await expect(page.locator('[data-test="theme-menu"]')).toHaveAttribute('aria-label', 'Color theme: Light')

  await chooseTheme(page, 'system')
  await expect(app).toHaveClass(/v-theme--dark/)
  await page.reload()
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(app).toHaveClass(/v-theme--light/)
})

test('an invalid saved theme falls back to the system', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ndm-color-theme', 'invalid'))
  await page.emulateMedia({ colorScheme: 'dark' })
  await openLogin(page)
  await expect(page.locator('.v-application')).toHaveClass(/v-theme--dark/)
  await expect(page.locator('[data-test="theme-menu"]')).toHaveAttribute('aria-label', 'Color theme: System')
})

test('themes remain usable when preference storage is unavailable', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript(() => {
    // Leave the development server's own storage available.
    const getItem = Storage.prototype.getItem
    const setItem = Storage.prototype.setItem
    Storage.prototype.getItem = function (key) {
      if (key === 'ndm-color-theme') throw new DOMException('Storage disabled', 'SecurityError')
      return getItem.call(this, key)
    }
    Storage.prototype.setItem = function (key, value) {
      if (key === 'ndm-color-theme') throw new DOMException('Storage disabled', 'SecurityError')
      return setItem.call(this, key, value)
    }
  })
  await page.emulateMedia({ colorScheme: 'light' })
  await openLogin(page)
  await chooseTheme(page, 'dark')
  await expect(page.locator('.v-application')).toHaveClass(/v-theme--dark/)
  await chooseTheme(page, 'light')
  await expect(page.locator('.v-application')).toHaveClass(/v-theme--light/)
  expect(errors).toEqual([])
})
