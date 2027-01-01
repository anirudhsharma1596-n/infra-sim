// The "⋯" button of the top bar, for what isn't needed often.
import { IconDots, IconDownload, IconUpload } from '@tabler/icons-react'
import { useEffect, useRef, useState } from 'react'
import { iconButton } from './buttons.ts'

const item = 'flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-page'

export function MoreMenu({ onImport, onExport }: { onImport: () => void; onExport: () => void }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  // Closed by Escape, and by clicking or tabbing anywhere else.
  useEffect(() => {
    if (!open) return
    const away = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      root.current?.querySelector('button')?.focus()
    }
    window.addEventListener('pointerdown', away, true)
    window.addEventListener('focusin', away)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('pointerdown', away, true)
      window.removeEventListener('focusin', away)
      window.removeEventListener('keydown', escape)
    }
  }, [open])

  const choose = (action: () => void) => () => {
    setOpen(false)
    action()
  }

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        className={iconButton}
        aria-label="More"
        title="Import or export"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <IconDots size={19} aria-hidden="true" />
      </button>
      {open && (
        <div className="absolute top-full right-0 z-20 mt-1 flex w-40 flex-col rounded-lg border border-line bg-surface p-1 text-sm shadow-lg">
          <button type="button" className={item} onClick={choose(onImport)}>
            <IconUpload size={16} aria-hidden="true" />
            Import
          </button>
          <button type="button" className={item} onClick={choose(onExport)}>
            <IconDownload size={16} aria-hidden="true" />
            Export
          </button>
        </div>
      )}
    </div>
  )
}
