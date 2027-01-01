// The three training lessons. Each shows the toy model's chances of giving each
// answer, and how your step changes them.
import { useState } from 'react'
import * as dpo from '../../engine/labs/dpo.ts'
import {
  ANSWERS,
  NAMES,
  QUESTION,
  softmax,
  START_SCORES,
} from '../../engine/labs/model.ts'
import * as rlhf from '../../engine/labs/rlhf.ts'
import * as sft from '../../engine/labs/sft.ts'
import { useAnswers } from '../../store/labStore.ts'
import { TimeChart } from '../charts/TimeChart.tsx'
import { percent } from '../format.ts'
import { LabFrame } from './LabFrame.tsx'
import { Bars, Heading } from './parts.tsx'

const color = (i: number) => `var(--series-${i + 1})`

const chances = (scores: number[]) =>
  softmax(scores).map((chance, i) => ({
    label: NAMES[i]!,
    value: chance,
    text: percent(chance),
    color: color(i),
  }))

function Answers() {
  return (
    <div className="flex flex-col gap-1">
      <Heading>The question and the four answers it knows</Heading>
      <p>“{QUESTION}”</p>
      <ul className="flex flex-col gap-0.5">
        {ANSWERS.map((answer, i) => (
          <li key={answer}>
            <strong>{NAMES[i]}:</strong> {answer}
          </li>
        ))}
      </ul>
    </div>
  )
}

interface TrainingProps {
  /** The scores at each point kept, or null before the code has been run. */
  path: number[][] | null
  /** Training steps between one point and the next. */
  every?: number
}

/** The model before and during training. */
function Training({ path, every = 1 }: TrainingProps) {
  const [shown, setShown] = useState<number | null>(null)
  const last = path ? path.length - 1 : 0
  const at = Math.min(shown ?? last, last)

  return (
    <>
      <div className="flex flex-col gap-1">
        <Heading>Before training</Heading>
        <Bars rows={chances(START_SCORES)} most={1} />
      </div>
      {!path && <p className="text-muted">Run your code to train the model.</p>}
      {path && (
        <>
          <label className="flex items-center gap-2">
            <span className="whitespace-nowrap">After step {at * every}</span>
            <input
              type="range"
              className="min-w-0 flex-1"
              min={0}
              max={last}
              value={at}
              onChange={(event) => setShown(Number(event.target.value))}
            />
          </label>
          <Bars rows={chances(path[at]!)} most={1} testId="chance" />
          <TimeChart
            title="Chance of each answer, as it trains"
            data={path.map((scores, i) => ({
              step: i * every,
              ...Object.fromEntries(softmax(scores).map((p, j) => [NAMES[j]!, p * 100])),
            }))}
            x="step"
            xName="Step"
            second={at * every}
            max={100}
            marks={[0, 25, 50, 75, 100]}
            format={(value) => `${Math.round(value)}%`}
            series={NAMES.map((name, i) => ({ key: name, name, color: color(i) }))}
          />
        </>
      )}
    </>
  )
}

function Papers({ links }: { links: [string, string][] }) {
  return (
    <p className="text-xs text-muted">
      Read more:{' '}
      {links.map(([title, href], i) => (
        <span key={href}>
          {i > 0 && '; '}
          <a className="underline" href={href} target="_blank" rel="noreferrer">
            {title}
          </a>
        </span>
      ))}
      . This toy has four scores; a real model has billions of weights behind them.
    </p>
  )
}

export function SftLab() {
  const answers = useAnswers<sft.SftAnswers>('sft')
  return (
    <LabFrame id="sft" title="Supervised fine tuning (SFT)" signature="sftStep(scores, shown, rate)">
      <p>
        A model that has only learned to carry on text answers in any old way. Supervised fine tuning
        shows it answers written by people, and nudges it towards them.
      </p>
      <p>
        The loss is cross-entropy, −ln of the chance it gave the shown answer. Each step goes a
        little way down its gradient.
      </p>
      <Answers />
      <p className="font-semibold">
        Your task: write one step. The person’s example is the “{NAMES[sft.SHOWN]}” answer.
      </p>
      <Training path={answers?.path ?? null} />
      <Papers links={[['Training language models to follow instructions with human feedback', 'https://arxiv.org/abs/2203.02155']]} />
    </LabFrame>
  )
}

export function DpoLab() {
  const answers = useAnswers<dpo.DpoAnswers>('dpo')
  return (
    <LabFrame
      id="dpo"
      title="Direct preference optimisation (DPO)"
      signature="dpoStep(scores, reference, chosen, rejected, rate, beta)"
    >
      <p>
        Writing perfect answers is hard. Saying which of two is better is easy. DPO learns from those
        comparisons directly, without training a separate reward model.
      </p>
      <p>
        Each step widens the gap between the chosen and the rejected answer, measured against the gap
        the starting model already had.
      </p>
      <Answers />
      <div className="flex flex-col gap-1">
        <Heading>What people preferred</Heading>
        <ul className="list-disc pl-5">
          {dpo.preferences.map(([chosen, rejected]) => (
            <li key={`${chosen}-${rejected}`}>
              “{NAMES[chosen]}” over “{NAMES[rejected]}”
            </li>
          ))}
        </ul>
      </div>
      <p className="font-semibold">Your task: write one DPO step.</p>
      <Training path={answers?.path ?? null} />
      <Papers links={[['Direct Preference Optimization', 'https://arxiv.org/abs/2305.18290']]} />
    </LabFrame>
  )
}

export function RlhfLab() {
  const answers = useAnswers<rlhf.RlhfAnswers>('rlhf')
  const [run, setRun] = useState(1)
  return (
    <LabFrame
      id="rlhf"
      title="Learning from human feedback (RLHF)"
      signature="rlhfStep(scores, reference, rewards, rate, beta)"
    >
      <p>
        RLHF works in two stages. First, people compare answers, and a reward model learns a number
        for each that explains their choices. Then the model is trained to earn more reward.
      </p>
      <p>
        Chasing reward alone can take a model somewhere strange, so a penalty, β × KL, holds it near
        the model it started from.
      </p>
      <Answers />
      <div className="flex flex-col gap-1">
        <Heading>What ten people chose</Heading>
        <ul className="list-disc pl-5">
          {rlhf.comparisons.map(([a, b, wins]) => (
            <li key={`${a}-${b}`}>
              “{NAMES[a]}” over “{NAMES[b]}”: {wins} of 10
            </li>
          ))}
        </ul>
        <Heading>The reward that explains it</Heading>
        <p data-testid="rewards">
          {rlhf.rewards.map((reward, i) => `${NAMES[i]} ${reward.toFixed(1)}`).join(' · ')}
        </p>
      </div>
      <p className="font-semibold">Your task: write one step of the second stage.</p>
      <label className="flex flex-col items-start gap-0.5 text-xs text-muted">
        Show the run with
        <select
          className="rounded-md border border-line bg-surface px-2 py-1 text-sm text-ink"
          value={run}
          onChange={(event) => setRun(Number(event.target.value))}
        >
          {rlhf.BETAS.map((beta, i) => (
            <option key={beta} value={i}>
              β = {beta}
            </option>
          ))}
        </select>
      </label>
      <Training path={answers?.paths[run] ?? null} every={rlhf.EVERY} />
      <Papers
        links={[
          ['Deep reinforcement learning from human preferences', 'https://arxiv.org/abs/1706.03741'],
          ['Training language models to follow instructions with human feedback', 'https://arxiv.org/abs/2203.02155'],
        ]}
      />
      <p className="text-xs text-muted">
        Real RLHF samples answers and uses PPO. With only four answers, the average can be worked out
        exactly, so this takes the same step without sampling.
      </p>
    </LabFrame>
  )
}
