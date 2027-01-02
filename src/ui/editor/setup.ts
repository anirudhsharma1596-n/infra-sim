import type { CompletionContext } from '@codemirror/autocomplete'
import { javascript, javascriptLanguage } from '@codemirror/lang-javascript'
import { python, pythonLanguage } from '@codemirror/lang-python'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { EditorView, hoverTooltip } from '@codemirror/view'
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
  '.cm-explained': {
    maxWidth: '18rem',
    padding: '8px 10px',
    fontSize: '12px',
    lineHeight: '1.4',
    borderRadius: '6px',
  },
  '.cm-explained strong': { display: 'block', fontFamily: 'monospace', fontSize: '12px' },
  '.cm-explained span': { display: 'block', fontWeight: '600' },
  '.cm-explained small': { display: 'block', fontSize: '12px', color: 'var(--muted)' },
})

const highlight = HighlightStyle.define([
  { tag: tags.keyword, color: 'var(--code-keyword)' },
  { tag: tags.string, color: 'var(--code-string)' },
  { tag: [tags.number, tags.bool, tags.null], color: 'var(--code-number)' },
  { tag: tags.comment, color: 'var(--code-comment)' },
  { tag: tags.function(tags.variableName), color: 'var(--code-function)' },
])

export const appearance = [theme, syntaxHighlighting(highlight)]

export const syntaxOf = (language: Language) => (language === 'python' ? python() : javascript())

/** Suggests the ids of connected components inside send('…'). */
export function sendCompletions(language: Language, targets: () => { id: string; name: string }[]) {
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

/** What is shown when the pointer rests on a word of the code. */
export interface Explained {
  from: number
  to: number
  title: string
  time?: string
  space?: string
  how: string
}

export type Explain = (code: string, index: number) => Explained | null

function card({ title, time, space, how }: Explained) {
  const dom = document.createElement('div')
  dom.className = 'cm-explained'
  const line = (tag: 'strong' | 'span' | 'small', text: string) => {
    dom.appendChild(document.createElement(tag)).textContent = text
  }
  line('strong', title)
  if (time) line('span', `Time: ${time}`)
  if (space) line('span', `Space: ${space}`)
  line('small', how)
  return dom
}

export const explanations = (explain: Explain) =>
  hoverTooltip((view, pos, side) => {
    const found = explain(view.state.doc.toString(), side < 0 ? pos - 1 : pos)
    if (!found) return null
    return { pos: found.from, end: found.to, above: true, create: () => ({ dom: card(found) }) }
  })
