import { basicSetup, EditorView } from 'codemirror'
import { useEffect, useRef } from 'react'
import type { Language } from '../../engine/project.ts'
import { appearance, syntaxOf } from './setup.ts'

interface Props {
  language: Language
  label: string
  /** The text to open with. Later changes come only from typing here. */
  value: string
  onChange: (value: string) => void
}

export function PlainEditor({ language, label, value, onChange }: Props) {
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
        syntaxOf(language),
        appearance,
        EditorView.contentAttributes.of({ 'aria-label': label }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) report.current(update.state.doc.toString())
        }),
      ],
    })
    return () => view.destroy()
  }, [label, language])

  return <div ref={container} className="h-full overflow-hidden" />
}
