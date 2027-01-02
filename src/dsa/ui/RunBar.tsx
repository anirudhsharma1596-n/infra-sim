// Run, step and reset, the examples, undo, and a line saying what is happening.
import {
  IconArrowBackUp,
  IconArrowForwardUp,
  IconPlayerPauseFilled,
  IconPlayerPlayFilled,
} from '@tabler/icons-react'
import { useReactFlow } from '@xyflow/react'
import { button, danger, iconButton, run as runButton } from '../../ui/buttons.ts'
import { FIT } from '../../ui/canvas/fit.ts'
import { emptyDesign } from '../engine/design.ts'
import { example, exampleIds, exampleLabels, type ExampleId } from '../engine/examples.ts'
import { useDsaStore } from '../store/dsaStore.ts'
import { usePlayStore } from '../store/playStore.ts'

const saveLabels = { saved: 'Saved', saving: 'Saving…', off: 'Not saved' }

export function RunBar() {
  const playing = usePlayStore((play) => play.playing)
  const starting = usePlayStore((play) => play.starting)
  const at = usePlayStore((play) => play.at)
  const total = usePlayStore((play) => play.result?.steps.length)
  const speed = usePlayStore((play) => play.speed)
  const status = usePlayStore((play) => play.status)
  const canUndo = useDsaStore((state) => state.past.length > 0)
  const canRedo = useDsaStore((state) => state.future.length > 0)
  const empty = useDsaStore((state) => state.design.blocks.length === 0)
  const saveState = useDsaStore((state) => state.saveState)
  const { fitView } = useReactFlow()
  const play = usePlayStore.getState
  const store = useDsaStore.getState

  const finished = total !== undefined && at >= total
  const label = playing ? 'Pause' : finished ? 'Run again' : at > 0 ? 'Continue' : 'Run'

  function load(id: ExampleId) {
    store().replace(example(id))
    play().reset('Example loaded. Press Run.')
    requestAnimationFrame(() => void fitView(FIT))
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface px-3 py-2 text-sm">
        <button
          type="button"
          className={`${runButton} min-w-29`}
          disabled={starting}
          onClick={() => void play().run()}
        >
          {playing ? (
            <IconPlayerPauseFilled size={14} aria-hidden="true" />
          ) : (
            <IconPlayerPlayFilled size={14} aria-hidden="true" />
          )}
          {label}
        </button>
        <button
          type="button"
          className={button}
          disabled={starting}
          onClick={() => void play().step()}
        >
          Step
        </button>
        <button type="button" className={button} onClick={() => play().reset('Back to the start.')}>
          Reset
        </button>
        <button type="button" className={button} onClick={() => play().cycleSpeed()}>
          Speed {speed}×
        </button>
        <select
          aria-label="Load an example"
          className="w-40 rounded-lg border border-line bg-surface px-2 py-1"
          value=""
          onChange={(event) => load(event.target.value as ExampleId)}
        >
          <option value="" disabled>
            Load an example…
          </option>
          {exampleIds.map((id) => (
            <option key={id} value={id}>
              {exampleLabels[id]}
            </option>
          ))}
        </select>
        <button
          type="button"
          className={danger}
          disabled={empty}
          onClick={() => {
            store().replace(emptyDesign())
            play().reset('Canvas cleared. Undo brings it back.')
          }}
        >
          Clear canvas
        </button>
        <div className="ml-auto flex items-center gap-1">
          <span className="mr-2 text-xs text-muted">{saveLabels[saveState]}</span>
          <button
            type="button"
            className={iconButton}
            aria-label="Undo"
            title="Undo"
            disabled={!canUndo}
            onClick={() => store().undo()}
          >
            <IconArrowBackUp size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={iconButton}
            aria-label="Redo"
            title="Redo"
            disabled={!canRedo}
            onClick={() => store().redo()}
          >
            <IconArrowForwardUp size={18} aria-hidden="true" />
          </button>
        </div>
      </div>
      <p
        role="status"
        data-testid="dsa-status"
        className={`border-b border-line bg-surface px-3 py-1 font-mono text-xs break-words ${
          status.bad ? 'text-fail' : ''
        }`}
      >
        {status.text}
      </p>
    </>
  )
}
