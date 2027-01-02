// What a DSA component runs, to read. It is changed on the DSA canvas.
import { blockTypes, hasCode } from '../../dsa/engine/blocks.ts'
import { nameOf } from '../../dsa/engine/design.ts'
import type { Block, DsaComponent } from '../../dsa/engine/types.ts'

/** The text a block runs or starts with, each under what it is. */
const textsOf = (block: Block) =>
  [
    [blockTypes[block.kind].setting?.label ?? 'Starting values', block.setting],
    ['Runs each time a value i arrives', hasCode(block.kind) ? block.code : ''],
    ['At the end', block.kind === 'code' ? block.atEnd : ''],
  ].filter(([, text]) => text!.trim())

export function AlgorithmCode({ id, algorithm }: { id: string; algorithm: DsaComponent }) {
  const { name, blocks, wires } = algorithm

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto p-3 text-sm">
      <p className="text-muted">
        <strong className="text-ink">{id}</strong> · {name}. It is read only here: change it on the
        DSA canvas, save it again, then use the new version.
      </p>
      <p className="font-mono text-xs">
        {wires.map(({ from, to, uses }) => `${from} ${uses ? 'uses' : '→'} ${to}`).join(' · ')}
      </p>
      {blocks.map((block) => {
        const texts = textsOf(block)
        if (!texts.length) return null
        return (
          <section key={block.id} className="flex flex-col gap-1">
            <h3 className="font-semibold">
              {nameOf(algorithm, block.id)}{' '}
              <code className="text-xs font-normal text-muted">{block.id}</code>
            </h3>
            {texts.map(([label, text]) => (
              <div key={label} className="flex flex-col gap-0.5">
                <span className="text-xs text-muted">{label}</span>
                <pre className="overflow-x-auto rounded-md border border-line bg-page p-2 font-mono text-xs">
                  {text}
                </pre>
              </div>
            ))}
          </section>
        )
      })}
    </div>
  )
}
