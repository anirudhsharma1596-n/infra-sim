import { useState } from 'react'

interface NumberFieldProps {
  label: string
  value: number
  min: number
  max: number
  onChange: (value: number) => void
  /** Wait until the field is left, or Enter pressed, so typing is one change. */
  onLeave?: boolean
  className?: string
}

export function NumberField({
  label,
  value,
  min,
  max,
  onChange,
  onLeave,
  className = 'w-24',
}: NumberFieldProps) {
  /** What is being typed, which may not be a usable number yet. */
  const [draft, setDraft] = useState<string | null>(null)

  const usable = (text: string) => text !== '' && Number(text) >= min && Number(text) <= max
  const finish = () => {
    if (onLeave && draft !== null && usable(draft)) onChange(Number(draft))
    setDraft(null)
  }

  return (
    <label className="flex flex-col gap-0.5 text-xs text-muted">
      {label}
      <input
        type="number"
        className={`${className} rounded-md border border-line bg-surface px-2 py-1 text-sm text-ink`}
        min={min}
        max={max}
        value={draft ?? String(value)}
        onChange={(event) => {
          const text = event.target.value
          setDraft(text)
          if (!onLeave && usable(text)) onChange(Number(text))
        }}
        onBlur={finish}
        onKeyDown={(event) => event.key === 'Enter' && finish()}
      />
    </label>
  )
}
