import { javascript } from '@codemirror/lang-javascript'
import { basicSetup, EditorView } from 'codemirror'
import { useEffect, useRef } from 'react'
import { appearance } from './setup.ts'

interface Props {
  label: string
  /** The text to open with. Later changes come only from typing here. */
  value: string
  onChange: (value: string) => void
}

export function PlainEditor({ label, value, onChange }: Props) {
  const container = useRef<HTMLDivElement>(null)
  const opening = useRef(value)
  const report = useRef(onChange)

  useEffect(() => {
    report.current = onChange
  })

  useEffect(() => {
    const view = new EditorView({
      doc: opening.current,
      parent: container.current!,
      extensions: [
        basicSetup,
        javascript(),
        appearance,
        EditorView.contentAttributes.of({ 'aria-label': label }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) report.current(update.state.doc.toString())
        }),
      ],
    })
    return () => view.destroy()
  }, [label])

  return <div ref={container} className="h-full overflow-hidden" />
}
