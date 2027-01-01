import type { CompletionContext } from '@codemirror/autocomplete'
import { javascript, javascriptLanguage } from '@codemirror/lang-javascript'
import { python, pythonLanguage } from '@codemirror/lang-python'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { EditorView } from '@codemirror/view'
import { tags } from '@lezer/highlight'
import type { Language } from '../../engine/project.ts'

// Colours come from index.css, so the editor follows the theme by itself.
const theme = EditorView.theme({
  '&': {
    height: '100%',
    backgroundColor: 'var(--surface)',
    color: 'var(--ink)',
    fontSize: '13px',
  },
  '.cm-content': { caretColor: 'var(--ink)' },
  '.cm-cursor': { borderLeftColor: 'var(--ink)' },
  '.cm-gutters': {
    backgroundColor: 'var(--surface)',
    color: 'var(--muted)',
    borderRightColor: 'var(--line)',
  },
  '.cm-activeLine, .cm-activeLineGutter': {
    backgroundColor: 'color-mix(in srgb, var(--ink) 6%, transparent)',
  },
  '.cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground':
    { backgroundColor: 'color-mix(in srgb, var(--ink) 18%, transparent)' },
  '.cm-tooltip': {
    backgroundColor: 'var(--surface)',
    color: 'var(--ink)',
    border: '1px solid var(--line)',
  },
})

const highlight = HighlightStyle.define([
  { tag: tags.keyword, color: 'var(--code-keyword)' },
  { tag: tags.string, color: 'var(--code-string)' },
  { tag: [tags.number, tags.bool, tags.null], color: 'var(--code-number)' },
  { tag: tags.comment, color: 'var(--code-comment)' },
  { tag: tags.function(tags.variableName), color: 'var(--code-function)' },
])

export const appearance = [theme, syntaxHighlighting(highlight)]

export const syntaxOf = (language: Language) =>
  language === 'python' ? python() : javascript()

/** Suggests the ids of connected components inside send('…'). */
export function sendCompletions(
  language: Language,
  targets: () => { id: string; name: string }[],
) {
  const syntax = language === 'python' ? pythonLanguage : javascriptLanguage
  return syntax.data.of({
    autocomplete: (context: CompletionContext) => {
      const typed = context.matchBefore(/\bsend\(\s*['"][\w-]*/)
      if (!typed) return null
      return {
        from: typed.from + typed.text.search(/['"]/) + 1,
        validFor: /^[\w-]*$/,
        options: targets().map(({ id, name }) => ({ label: id, detail: name, type: 'variable' })),
      }
    },
  })
}
