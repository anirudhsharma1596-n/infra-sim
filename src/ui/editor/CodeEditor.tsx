import { Transaction } from '@codemirror/state'
import { basicSetup, EditorView } from 'codemirror'
import { useEffect, useRef } from 'react'
import { displayName } from '../../engine/design.ts'
import { codeFor } from '../../engine/logic/job.ts'
import type { Language, Project } from '../../engine/project.ts'
import { scenarioOf } from '../../scenarios/index.ts'
import { useDesignStore } from '../../store/designStore.ts'
import { useDockStore } from '../../store/dockStore.ts'
import { appearance, sendCompletions, syntaxOf } from './setup.ts'

function codeOf(project: Project, nodeId: string): string {
  const node = project.nodes.find((other) => other.id === nodeId)
  return node ? codeFor(node, scenarioOf(project), project) : ''
}

function targetsOf(nodeId: string) {
  const { edges, nodes } = useDesignStore.getState().project
  return nodes
    .filter((node) => edges.some((edge) => edge.from === nodeId && edge.to === node.id))
    .map((node) => ({ id: node.id, name: displayName(node) }))
}

/** One editor for one component in one language: give it a key of both. */
export function CodeEditor({ nodeId, language }: { nodeId: string; language: Language }) {
  const container = useRef<HTMLDivElement>(null)
  const editor = useRef<EditorView | null>(null)
  const code = useDesignStore((state) => codeOf(state.project, nodeId))
  const jump = useDockStore((state) => state.jump)

  useEffect(() => {
    const view = new EditorView({
      doc: codeOf(useDesignStore.getState().project, nodeId),
      parent: container.current!,
      extensions: [
        basicSetup,
        syntaxOf(language),
        sendCompletions(language, () => targetsOf(nodeId)),
        appearance,
        EditorView.contentAttributes.of({ 'aria-label': `Code for ${nodeId}` }),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged) return
          const text = update.state.doc.toString()
          const { project, setCode } = useDesignStore.getState()
          // The other language's text must never be saved as this one's.
          if ((project.language ?? 'javascript') !== language) return
          if (text !== codeOf(project, nodeId)) setCode(nodeId, text)
        }),
      ],
    })
    editor.current = view
    return () => {
      view.destroy()
      editor.current = null
    }
  }, [nodeId, language])

  // Undo, redo and import change the code from outside the editor.
  useEffect(() => {
    const view = editor.current
    if (!view || view.state.doc.toString() === code) return
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: code },
      annotations: Transaction.addToHistory.of(false),
    })
  }, [code])

  useEffect(() => {
    const view = editor.current
    if (!view || jump?.nodeId !== nodeId) return
    const line = view.state.doc.line(Math.min(Math.max(jump.line, 1), view.state.doc.lines))
    view.dispatch({ selection: { anchor: line.from, head: line.to }, scrollIntoView: true })
    view.focus()
    useDockStore.setState({ jump: null })
  }, [jump, nodeId])

  // nokey: the canvas must not treat typing here as its shortcuts.
  return <div ref={container} className="nokey h-full overflow-hidden" />
}
