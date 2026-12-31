export type Theme = 'light' | 'dark'

/** Also read by the script in index.html, so change both together. */
const THEME_KEY = 'system-sim:theme'

export function savedTheme(): Theme | null {
  try {
    const value = localStorage.getItem(THEME_KEY)
    return value === 'light' || value === 'dark' ? value : null
  } catch {
    return null
  }
}

export function saveTheme(theme: Theme) {
  try {
    localStorage.setItem(THEME_KEY, theme)
  } catch {
    // Storage can be blocked; the choice is then not remembered.
  }
}
