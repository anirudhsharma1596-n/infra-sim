import { basicSetup, EditorView } from 'codemirror'
import { useEffect, useRef } from 'react'
import type { Language } from '../../engine/project.ts'
import { appearance, explanations, syntaxOf, type Explain } from './setup.ts'

interface Props {
  language: Language
  label: string
  /** The text to open with. Later changes come only from typing here. */
  value: string
  onChange: (value: string) => void
  /** What to say about the word under the pointer, if anything. */
  explain?: Explain
}

export function PlainEditor({ language, label, value, onChange, explain }: Props) {
  const container = useRef<HTMLDivElement>(null)
  const opening = useRef(value)
  const report = useRef(onChange)
  const ask = useRef(explain)

  useEffect(() => {
    report.current = onChange
    ask.current = explain
  })

  useEffect(() => {
    const view = new EditorView({
      doc: opening.current,
      parent: container.current!,
      extensions: [
        basicSetup,
        syntaxOf(language),
        appearance,
        explanations((code, index) => ask.current?.(code, index) ?? null),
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
