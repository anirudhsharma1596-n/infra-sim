import { languages, type Language } from '../engine/project.ts'

const languageNames: Record<Language, string> = {
  javascript: 'JavaScript',
  python: 'Python',
}

interface Props {
  value: Language
  onChange: (language: Language) => void
}

export function LanguageSelect({ value, onChange }: Props) {
  return (
    <select
      aria-label="Language"
      className="cursor-pointer rounded-md border border-line bg-surface px-1.5 py-1 text-xs text-ink"
      value={value}
      onChange={(event) => onChange(event.target.value as Language)}
    >
      {languages.map((language) => (
        <option key={language} value={language}>
          {languageNames[language]}
        </option>
      ))}
    </select>
  )
}
