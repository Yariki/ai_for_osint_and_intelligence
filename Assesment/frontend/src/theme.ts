export type ThemePreference = 'light' | 'dark' | 'system'

const STORAGE_KEY = 'ndm-color-theme'

export function readThemePreference(): ThemePreference {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved === 'light' || saved === 'dark') return saved
  } catch {
    // Storage may be disabled; the system theme is still available.
  }
  return 'system'
}

export function saveThemePreference(preference: ThemePreference): void {
  try {
    localStorage.setItem(STORAGE_KEY, preference)
  } catch {
    // Changing the theme still works for the current session.
  }
}
