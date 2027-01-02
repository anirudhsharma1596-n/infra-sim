// Saving the canvas as a component, and the components saved so far.
import { IconTrash } from '@tabler/icons-react'
import { useState } from 'react'
import { button, danger, good } from '../../ui/buttons.ts'
import { testEnds } from '../engine/check.ts'
import { MAX_NAME } from '../engine/schema.ts'
import type { DsaComponent, DsaDesign } from '../engine/types.ts'
import { useComponentStore } from '../store/componentStore.ts'
import { useDsaStore } from '../store/dsaStore.ts'

function Saved({ component }: { component: DsaComponent }) {
  const [asked, setAsked] = useState(false)
  const { name } = component

  return (
    <li
      data-testid="component"
      className="flex flex-wrap items-center gap-2 rounded-md border border-line p-2"
    >
      <span className="min-w-0 flex-1 truncate text-sm font-medium">{name}</span>
      <button
        type="button"
        className={button}
        aria-label={`Open ${name}`}
        onClick={() => useDsaStore.getState().replace(component)}
      >
        Open
      </button>
      <button
        type="button"
        className={danger}
        aria-label={asked ? `Really delete ${name}` : `Delete ${name}`}
        // Asked twice, as there is no undo for this.
        onClick={() => (asked ? void useComponentStore.getState().remove(name) : setAsked(true))}
        onBlur={() => setAsked(false)}
      >
        <IconTrash size={16} aria-hidden="true" />
        {asked && 'Delete?'}
      </button>
    </li>
  )
}

export function ComponentPanel() {
  const design = useDsaStore((state) => state.design)
  const saved = useComponentStore((state) => state.saved)
  const problem = useComponentStore((state) => state.problem)
  /** The canvas as it was saved, so the note about it goes once it changes. */
  const [done, setDone] = useState<DsaDesign | null>(null)
  const { input, output } = testEnds(design)
  const name = (design.name ?? '').trim()
  const replaces = saved.some((other) => other.name === name)

  const save = () => {
    useDsaStore.getState().setName(name)
    const now = useDsaStore.getState().design
    void useComponentStore.getState().save(name, now)
    setDone(now)
  }

  return (
    <>
      <p className="text-sm text-muted">
        Save this canvas, then use it on an infra canvas. A call puts a list into Input and gets
        back what reaches Output.
      </p>
      <form
        className="flex flex-col items-start gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          save()
        }}
      >
        <label className="flex w-full flex-col gap-0.5 text-xs text-muted">
          Name
          <input
            aria-label="Name of the component"
            className="rounded-md border border-line bg-page px-2 py-1 text-sm text-ink"
            maxLength={MAX_NAME}
            placeholder="Such as: Remove duplicates"
            value={design.name ?? ''}
            onChange={(event) => useDsaStore.getState().setName(event.target.value)}
          />
        </label>
        <button type="submit" className={good} disabled={!name || !input || !output}>
          {replaces ? 'Replace the saved one' : 'Save as component'}
        </button>
        {(!input || !output) && (
          <p className="text-xs text-muted">It needs an Input and an Output.</p>
        )}
        <p role="status" data-testid="saved-note" className="text-sm">
          {done === design && 'Saved. On an infra canvas it is under DSA components.'}
        </p>
        {problem && (
          <p role="alert" className="text-sm text-fail">
            {problem}
          </p>
        )}
      </form>
      {saved.length > 0 && (
        <section className="flex flex-col gap-2" aria-label="Saved components">
          <h3 className="text-sm font-semibold">Saved components</h3>
          <ul className="flex flex-col gap-2">
            {saved.map((component) => (
              <Saved key={component.name} component={component} />
            ))}
          </ul>
          <p className="text-xs text-muted">
            A box already on a canvas keeps its own copy. It offers the newer one when you save
            again.
          </p>
        </section>
      )}
    </>
  )
}
