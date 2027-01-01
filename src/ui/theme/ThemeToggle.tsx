import { IconMoon, IconSun } from '@tabler/icons-react'
import { useEffect, useState } from 'react'
import { iconButton } from '../buttons.ts'
import { saveTheme, savedTheme, type Theme } from './theme.ts'

export function ThemeToggle() {
  // index.html has already chosen a theme before React starts.
  const [theme, setTheme] = useState<Theme>(() =>
    document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
  )

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  // Follow the system setting until the user has chosen.
  useEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    const follow = () => {
      if (!savedTheme()) setTheme(query.matches ? 'dark' : 'light')
    }
    query.addEventListener('change', follow)
    return () => query.removeEventListener('change', follow)
  }, [])

  const next: Theme = theme === 'dark' ? 'light' : 'dark'

  const Picture = next === 'dark' ? IconMoon : IconSun

  return (
    <button
      type="button"
      onClick={() => {
        saveTheme(next)
        setTheme(next)
      }}
      aria-label={`Switch to ${next} theme`}
      title={`Switch to ${next} theme`}
      className={iconButton}
    >
      <Picture size={19} aria-hidden="true" />
    </button>
  )
}
