import { useEffect, useState } from 'react'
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

  return (
    <button
      type="button"
      onClick={() => {
        saveTheme(next)
        setTheme(next)
      }}
      aria-label={`Switch to ${next} theme`}
      className="flex cursor-pointer items-center gap-2 rounded-md border border-line px-3 py-1.5 text-sm hover:bg-page focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      <span aria-hidden="true">{next === 'dark' ? '☾' : '☀'}</span>
      {next === 'dark' ? 'Dark' : 'Light'}
    </button>
  )
}
