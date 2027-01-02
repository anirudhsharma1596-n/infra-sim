// An Agent Loop: who picks the next step, its boxes and its check, and for a box
// inside one, when it runs there.
import { IconPlus } from '@tabler/icons-react'
import { loopChoices, settings, valuesOf } from '../../catalog/settings.ts'
import { displayName } from '../../engine/design.ts'
import {
  ancestorsOf,
  canApprove,
  canBeStep,
  canHandOver,
  canJudge,
  criticOf,
  decidingProblem,
  emptyProblem,
  MAX_TRIES,
  picksOf,
  planOf,
  rowsOf,
  rulesOf,
} from '../../engine/loop.ts'
import type { ProjectNode } from '../../engine/project.ts'
import { useDesignStore } from '../../store/designStore.ts'
import { button, good } from '../buttons.ts'
import { Setting } from './Settings.tsx'

const heading = 'text-xs font-semibold tracking-wide text-muted uppercase'
const field = 'rounded-md border border-line bg-surface px-1.5 py-1 text-sm text-ink'

/**
 * A box's number. There are never more numbers needed than boxes. Where the
 * model picks, a box may have none.
 */
function StepNumber({
  node,
  count,
  dynamic,
}: {
  node: ProjectNode
  count: number
  dynamic: boolean
}) {
  const number = dynamic ? node.first : (node.step ?? 1)
  const highest = Math.max(count, number ?? 0)

  return (
    <select
      aria-label={`Step of ${displayName(node)}`}
      className={field}
      value={number ?? ''}
      onChange={(event) => {
        const chosen = event.target.value
        useDesignStore.getState().setStep(node.id, chosen ? Number(chosen) : null)
      }}
    >
      {dynamic && <option value="">{node.type === 'ai-model' ? '★ decides' : '? picked'}</option>}
      {Array.from({ length: highest }, (_, i) => (
        <option key={i + 1} value={i + 1}>
          {i + 1}
        </option>
      ))}
    </select>
  )
}

const inOrder = 'Smaller numbers run first. Boxes with the same number run at the same time.'
const byModel =
  '★ is the LLM that picks. It picks the ? boxes, by their descriptions, as it needs them. Boxes with a number run first, every time.'
const handed = ' A ⇒ box is handed the user: its answer is the answer.'
const checks = 'It runs after the others. A “no” runs the whole loop again, told why.'

const additions = [
  ['tool', 'Tool'],
  ['ai-model', 'LLM'],
  ['agent', 'Agent'],
  ['agent-loop', 'Loop'],
] as const

/** What the loop does when a step fails, and whether a person is asked first. */
function StepRules({
  node,
  dynamic,
  checking,
  deciding,
}: {
  node: ProjectNode
  dynamic: boolean
  checking: boolean
  /** The LLM that picks: with no model there is nobody to carry on. */
  deciding: boolean
}) {
  const { setRules } = useDesignStore.getState()

  return (
    <>
      <label className="flex w-full flex-col gap-1">
        Tries while it fails
        <select
          className={field}
          value={node.tries ?? 1}
          onChange={(event) => setRules(node.id, { tries: Number(event.target.value) })}
        >
          {Array.from({ length: MAX_TRIES }, (_, i) => (
            <option key={i + 1} value={i + 1}>
              {i + 1}
            </option>
          ))}
        </select>
      </label>
      {!checking && !deciding && (
        <label className="flex w-full flex-col gap-1">
          If it still fails
          <select
            className={field}
            value={node.goOn ? 'go-on' : 'stop'}
            onChange={(event) => setRules(node.id, { goOn: event.target.value === 'go-on' })}
          >
            <option value="stop">Stop the loop</option>
            <option value="go-on">{dynamic ? 'Tell the model' : 'Carry on without it'}</option>
          </select>
        </label>
      )}
      {!checking && canApprove(node.type) && (
        <>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={!!node.approval}
              onChange={(event) =>
                setRules(node.id, { approval: event.target.checked ? 'yes' : null })
              }
            />
            A person must say yes first
          </label>
          {node.approval && (
            <>
              <label className="flex w-full flex-col gap-1">
                The person says
                <select
                  className={field}
                  value={node.approval}
                  onChange={(event) =>
                    setRules(node.id, { approval: event.target.value as 'yes' | 'no' })
                  }
                >
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </select>
              </label>
              <p className="-mt-1 text-xs text-muted">
                A person takes too long to keep anyone waiting. The user is told 202 at once, and
                the loop carries on after the answer, which is set here. Saving the run while it
                waits isn’t modelled.
              </p>
            </>
          )}
        </>
      )}
    </>
  )
}

/** What a loop's check is, or how to give it one. */
function Check({ loop, critic }: { loop: ProjectNode; critic: ProjectNode | null }) {
  const nodes = useDesignStore((state) => state.project.nodes)
  const { addCritic, setCritic, takeOut } = useDesignStore.getState()
  const candidates = nodes.filter((other) => other.loop === loop.id && canJudge(other.type))
  const param = (type: 'agent-loop' | 'ai-model', key: string) =>
    settings[type].find((other) => other.key === key)!

  return (
    <section className="flex flex-col items-start gap-2" aria-label="Check">
      <h3 className={heading}>Repeat until it passes</h3>
      {critic ? (
        <>
          <p>
            <span aria-hidden="true">✓ </span>
            {displayName(critic)} <code className="text-xs text-muted">{critic.id}</code> checks what
            comes out.
          </p>
          <p className="text-muted">
            {checks}
            {critic.type !== 'ai-model' &&
              ' It is your code: answer { pass: true }, or { pass: false, because }.'}
          </p>
          <div className="flex w-full flex-col gap-2">
            <Setting
              id={loop.id}
              param={param('agent-loop', 'maxRounds')}
              values={valuesOf('agent-loop', loop.params.aws)}
            />
            {critic.type === 'ai-model' && (
              <Setting
                id={critic.id}
                param={param('ai-model', 'rejects')}
                values={valuesOf('ai-model', critic.params.aws)}
              />
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={button} onClick={() => setCritic(loop.id, null)}>
              Stop checking
            </button>
            <button type="button" className={button} onClick={() => takeOut(critic.id)}>
              Take out {displayName(critic)}
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="text-muted">
            A check (or critic) judges what came out, and the loop runs again until it says yes.
          </p>
          <button type="button" className={good} onClick={() => addCritic(loop.id)}>
            <IconPlus size={16} aria-hidden="true" />
            LLM as the check
          </button>
          {candidates.length > 0 && (
            <label className="flex w-full flex-col gap-1">
              Or use a box in the loop
              <select
                className={field}
                value=""
                onChange={(event) => setCritic(loop.id, event.target.value)}
              >
                <option value="">Choose…</option>
                {candidates.map((other) => (
                  <option key={other.id} value={other.id}>
                    {displayName(other)} ({other.id})
                  </option>
                ))}
              </select>
            </label>
          )}
        </>
      )}
    </section>
  )
}

export function Loop({ node }: { node: ProjectNode }) {
  const nodes = useDesignStore((state) => state.project.nodes)
  const { addStep, joinLoop, takeOut } = useDesignStore.getState()
  const plan = planOf(nodes, node.id)
  const inside = rowsOf(nodes, node.id).flat()
  // The check has a part of its own, below.
  const members = inside.filter((member) => member.id !== plan.critic?.id)
  // Not itself, nor a loop it is inside.
  const around = [node.id, ...ancestorsOf(nodes, node.id)]
  const others = nodes.filter(
    (other) => canBeStep(other.type) && other.loop !== node.id && !around.includes(other.id),
  )
  const values = valuesOf('agent-loop', node.params.aws)
  const chosen = settings['agent-loop'].filter(
    (param) =>
      loopChoices.includes(param.key) &&
      param.key !== 'maxRounds' &&
      (param.when?.(values) ?? true),
  )
  const problem =
    inside.length > 0 ? (emptyProblem(nodes, node.id) ?? decidingProblem(plan)) : null
  const unexplained = plan.picked.filter((other) => !other.description)

  return (
    <>
      <section className="flex flex-col gap-2" aria-label="Loop type">
        {chosen.map((param) => (
          <Setting key={param.key} id={node.id} param={param} values={values} />
        ))}
      </section>
      <section className="flex flex-col gap-2" aria-label="Steps">
        <h3 className={heading}>Steps</h3>
        {members.length === 0 ? (
          <p className="text-muted">
            None yet. Drag a Tool, an LLM or an Agent into the loop, or add one here.
          </p>
        ) : (
          <ul className="flex flex-col gap-1">
            {members.map((member) => (
              <li key={member.id} className="flex items-center gap-2">
                <StepNumber node={member} count={members.length} dynamic={plan.dynamic} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{displayName(member)}</span>
                  <code className="block truncate text-xs text-muted">{member.id}</code>
                  {rulesOf(member).length > 0 && (
                    <span className="block text-xs text-muted">
                      {rulesOf(member).join(' · ')}
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  className={button}
                  aria-label={`Take out ${displayName(member)}`}
                  onClick={() => takeOut(member.id)}
                >
                  Take out
                </button>
              </li>
            ))}
          </ul>
        )}
        {problem && <p className="text-warn">▲ {problem}.</p>}
        {unexplained.length > 0 && (
          <p className="text-warn">
            ▲ No description yet: {unexplained.map(displayName).join(', ')}. The model picks a box
            by it.
          </p>
        )}
        <p className="text-muted">
          {plan.dynamic ? byModel : inOrder}
          {plan.handoffs.length > 0 && handed}
        </p>
        <div className="flex flex-wrap gap-2">
          {additions.map(([type, label]) => (
            <button key={type} type="button" className={good} onClick={() => addStep(node.id, type)}>
              <IconPlus size={16} aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
        {others.length > 0 && (
          <label className="flex flex-col gap-1">
            Move a box in
            <select
              className={field}
              value=""
              onChange={(event) => joinLoop(event.target.value, node.id)}
            >
              <option value="">Choose…</option>
              {others.map((other) => (
                <option key={other.id} value={other.id}>
                  {displayName(other)} ({other.id})
                </option>
              ))}
            </select>
          </label>
        )}
      </section>
      <Check loop={node} critic={plan.critic} />
    </>
  )
}

export function InLoop({ node }: { node: ProjectNode }) {
  const nodes = useDesignStore((state) => state.project.nodes)
  const loop = nodes.find((other) => other.id === node.loop)
  if (!loop) return null
  const critic = criticOf(nodes, loop.id)
  const checking = critic?.id === node.id
  const count = nodes.filter((other) => other.loop === loop.id && other !== critic).length
  const dynamic = picksOf(loop)
  // A loop explains the marks under its own steps, so here it only says what is so.
  const shortly = !dynamic
    ? inOrder
    : node.first === undefined
      ? `The LLM of ${displayName(loop)} picks it, by the description under “Name and job”.`
      : 'It runs first, every time.'

  return (
    <section className="flex flex-col items-start gap-2" aria-label="Agent Loop">
      <h3 className={heading}>In {displayName(loop)}</h3>
      {checking ? (
        <p className="text-muted">✓ The check of {displayName(loop)}. {checks}</p>
      ) : (
        <>
          <label className="flex items-center gap-2">
            Step
            <StepNumber node={node} count={count} dynamic={dynamic} />
          </label>
          <p className="text-muted">
            {node.type === 'agent-loop' ? shortly : dynamic ? byModel : inOrder}
            {dynamic && node.handoff && node.first === undefined && handed}
          </p>
        </>
      )}
      {canJudge(node.type) && (
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={checking}
            onChange={(event) =>
              useDesignStore.getState().setCritic(loop.id, event.target.checked ? node.id : null)
            }
          />
          Checks the answer (critic)
        </label>
      )}
      <StepRules
        node={node}
        dynamic={dynamic}
        checking={checking}
        deciding={dynamic && node.type === 'ai-model' && node.first === undefined}
      />
      {/* Only where a model picks it is there anyone to hand over. */}
      {!checking && dynamic && node.first === undefined && canHandOver(node.type) && (
        <>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={!!node.handoff}
              onChange={(event) =>
                useDesignStore.getState().setHandoff(node.id, event.target.checked)
              }
            />
            Answers the user itself (handoff)
          </label>
          <p className="-mt-1 text-xs text-muted">
            Once picked, its answer goes straight to the user. The model of {displayName(loop)} isn’t
            asked again, so anything else in the question is left undone.
          </p>
        </>
      )}
      <button
        type="button"
        className={button}
        onClick={() => useDesignStore.getState().takeOut(node.id)}
      >
        Take out of the loop
      </button>
    </section>
  )
}
