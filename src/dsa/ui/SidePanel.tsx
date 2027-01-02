// The selected block's values and code, the test cases, the cost or saving, and
// under them everything that has happened so far.
import { IconChartLine, IconChecklist, IconPuzzle, IconSquare } from '@tabler/icons-react'
import { useEffect, useRef } from 'react'
import { danger } from '../../ui/buttons.ts'
import { PlainEditor } from '../../ui/editor/PlainEditor.tsx'
import { Tab } from '../../ui/Tab.tsx'
import { blockTypes, hasCode, isData } from '../engine/blocks.ts'
import { costAt, namesIn, type Named } from '../engine/complexity.ts'
import { nameOf, wireId } from '../engine/design.ts'
import type { Block, DsaDesign } from '../engine/types.ts'
import { useDsaStore } from '../store/dsaStore.ts'
import { usePlayStore } from '../store/playStore.ts'
import { useTestStore } from '../store/testStore.ts'
import { BlockIcon } from './BlockIcon.tsx'
import { ComponentPanel } from './ComponentPanel.tsx'
import { CostPanel } from './CostPanel.tsx'
import { TestPanel } from './TestPanel.tsx'

function Code({
  id,
  label,
  value,
  part,
  named,
}: {
  id: string
  label: string
  value: string
  part: 'code' | 'atEnd'
  named: Named
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm font-medium">{label}</span>
      <div
        className={`overflow-hidden rounded-md border border-line ${part === 'code' ? 'h-36' : 'h-20'}`}
      >
        <PlainEditor
          language="javascript"
          label={label}
          value={value}
          onChange={(text) => useDsaStore.getState().edit(id, { [part]: text })}
          explain={(code, index) => costAt(code, index, named)}
        />
      </div>
    </div>
  )
}

/** The data blocks a Code block may call: the same as its dashed wires. */
function Uses({ design, block }: { design: DsaDesign; block: Block }) {
  const data = design.blocks.filter((other) => isData(other.kind))
  const { connect, remove } = useDsaStore.getState()

  return (
    <fieldset className="flex flex-col gap-1 text-sm">
      <legend className="mb-1 font-medium">Blocks this code can use</legend>
      {data.length === 0 && (
        <p className="text-xs text-muted">Add a Map, Stack or another data block to use one.</p>
      )}
      {data.map((other) => {
        const wire = { from: block.id, to: other.id, uses: true }
        const joined = design.wires.some((w) => wireId(w) === wireId(wire))
        return (
          <label key={other.id} className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={joined}
              onChange={() =>
                joined ? remove([], [wireId(wire)]) : connect(block.id, other.id, true)
              }
            />
            {nameOf(design, other.id)}
            <span className="text-xs text-muted">
              as <code className="font-mono">{other.id}</code>
            </span>
          </label>
        )
      })}
    </fieldset>
  )
}

function BlockForm({ design, block }: { design: DsaDesign; block: Block }) {
  const { help, setting } = blockTypes[block.kind]
  const id = block.id
  const named = namesIn(design, block)

  return (
    <>
      <div className="flex items-center gap-2">
        <BlockIcon kind={block.kind} size="box" />
        <h2 className="min-w-0 flex-1 truncate font-semibold">{nameOf(design, id)}</h2>
        <button
          type="button"
          className={danger}
          onClick={() => useDsaStore.getState().remove([id], [])}
        >
          Delete block
        </button>
      </div>
      <p className="text-sm text-muted">{help}</p>
      {setting && (
        <label className="flex flex-col gap-1 text-sm font-medium">
          {setting.label}
          <input
            className="rounded-md border border-line bg-page px-2 py-1 font-mono font-normal"
            value={block.setting}
            spellCheck={false}
            onChange={(event) => useDsaStore.getState().edit(id, { setting: event.target.value })}
          />
        </label>
      )}
      {block.kind === 'code' && <Uses design={design} block={block} />}
      {hasCode(block.kind) && (
        <>
          <Code
            id={id}
            part="code"
            label="Runs each time a value i arrives"
            value={block.code}
            named={named}
          />
          <p className="text-xs text-muted">
            Point at a word in the code to see its time and space.
          </p>
        </>
      )}
      {block.kind === 'code' && (
        <>
          <Code id={id} part="atEnd" label="At the end" value={block.atEnd} named={named} />
          <p className="text-xs text-muted">
            Runs once, after the last value. Use it to return one answer.
          </p>
        </>
      )}
    </>
  )
}

function Selected() {
  const design = useDsaStore((state) => state.design)
  const blocks = useDsaStore((state) => state.selectedBlocks)
  const wires = useDsaStore((state) => state.selectedWires)
  // Undo and examples change the code from outside, so the editors reopen.
  const revision = useDsaStore((state) => state.revision)
  const block = design.blocks.find((other) => other.id === blocks[0])
  const wire = design.wires.find((other) => wireId(other) === wires[0])

  if (block) return <BlockForm key={`${block.id}:${revision}`} design={design} block={block} />
  if (wire) {
    return (
      <>
        <h2 className="font-semibold">
          Wire: {nameOf(design, wire.from)} {wire.uses ? 'uses' : '→'} {nameOf(design, wire.to)}
        </h2>
        <button
          type="button"
          className={`${danger} self-start`}
          onClick={() => useDsaStore.getState().remove([], [wireId(wire)])}
        >
          Remove wire
        </button>
      </>
    )
  }
  return (
    <p className="text-sm text-muted">
      Click a block to see its values and code. Drag from an out dot to an in dot to connect two
      blocks. Click a wire to remove it.
    </p>
  )
}

function History() {
  const log = usePlayStore((play) => play.log)
  const list = useRef<HTMLOListElement>(null)

  // The newest line stays in sight.
  useEffect(() => {
    const element = list.current!
    element.scrollTop = element.scrollHeight
  }, [log])

  return (
    <section
      aria-label="What happened"
      className="flex h-56 shrink-0 flex-col gap-1 border-t border-line p-3"
    >
      <h2 className="text-sm font-semibold">What happened</h2>
      {log.length === 0 && <p className="text-sm text-muted">Each move is listed here.</p>}
      <ol
        ref={list}
        className="min-h-0 list-decimal overflow-y-auto pl-8 font-mono text-xs leading-relaxed"
      >
        {log.map((line, at) => (
          <li key={at} className="break-words">
            {line}
          </li>
        ))}
      </ol>
    </section>
  )
}

function Tabs() {
  const panel = useDsaStore((state) => state.panel)
  const count = useDsaStore((state) => state.design.tests?.length ?? 0)
  const results = useTestStore((state) => state.results)
  const passed = results?.filter((result) => result.passed).length
  const { show } = useDsaStore.getState()

  return (
    <div className="flex gap-0.5 border-b border-line px-1.5 pt-1">
      <Tab
        tight
        tone="box"
        icon={<IconSquare size={16} />}
        selected={panel === 'block'}
        onClick={() => show('block')}
      >
        Block
      </Tab>
      <Tab
        tight
        tone="tests"
        icon={<IconChecklist size={16} />}
        selected={panel === 'tests'}
        onClick={() => show('tests')}
      >
        Tests{results ? ` ${passed}/${results.length}` : count > 0 ? ` (${count})` : ''}
      </Tab>
      <Tab
        tight
        tone="load"
        icon={<IconChartLine size={16} />}
        selected={panel === 'cost'}
        onClick={() => show('cost')}
      >
        Cost
      </Tab>
      <Tab
        tight
        tone="code"
        icon={<IconPuzzle size={16} />}
        selected={panel === 'component'}
        onClick={() => show('component')}
      >
        Save
      </Tab>
    </div>
  )
}

export function SidePanel() {
  const panel = useDsaStore((state) => state.panel)

  return (
    <aside
      aria-label="Block, tests and saving"
      className="flex w-80 shrink-0 flex-col border-l border-line bg-surface 2xl:w-96"
    >
      <Tabs />
      {/* Each tab starts at its top, however far the last one was scrolled. */}
      <div key={panel} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
        {panel === 'tests' && <TestPanel />}
        {panel === 'cost' && <CostPanel />}
        {panel === 'component' && <ComponentPanel />}
        {panel === 'block' && <Selected />}
      </div>
      <History />
    </aside>
  )
}
