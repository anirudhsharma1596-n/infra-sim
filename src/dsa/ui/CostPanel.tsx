// The steps the canvas takes (time) and the values it holds (space), against the
// values in Input: a sentence about how each grows, charts, and the numbers.
import { run as runButton } from '../../ui/buttons.ts'
import { TimeChart } from '../../ui/charts/TimeChart.tsx'
import { count } from '../../ui/format.ts'
import { growth, MAX_WORK, spaceGrowth, type CostPoint } from '../engine/cost.ts'
import { useCostStore } from '../store/costStore.ts'

/** 1,500,000 as "1.5M", to fit beside the chart. */
const short = (value: number) =>
  value >= 1e6
    ? `${+(value / 1e6).toFixed(2)}M`
    : value >= 1e3
      ? `${+(value / 1e3).toFixed(2)}k`
      : count(value)

const steps = (point: CostPoint) => (point.over ? `over ${short(MAX_WORK)}` : count(point.steps))

const cell = 'border-b border-line py-1 pr-2'

function Chart({
  points,
  title,
  of,
  name,
  color,
}: {
  points: CostPoint[]
  title: string
  of: 'steps' | 'space'
  name: string
  color: string
}) {
  return (
    <TimeChart
      title={title}
      data={points.map((point) => ({ items: point.items, [of]: point[of] }))}
      x="items"
      xName="Items"
      xMarks={points.map((point) => point.items).filter((items) => items !== 100)}
      height={140}
      format={short}
      series={[{ key: of, name, color }]}
    />
  )
}

function Measured({ points }: { points: CostPoint[] }) {
  // A size that couldn't be counted has no height to draw.
  const drawn = points.filter((point) => !point.over)

  return (
    <>
      <section aria-label="Time" className="flex flex-col gap-1">
        <h3 className="text-sm font-semibold">Time</h3>
        <p role="status" data-testid="growth" className="text-sm">
          {growth(points)}
        </p>
        {drawn.length > 1 && (
          <Chart
            points={drawn}
            title="Steps against items"
            of="steps"
            name="Steps"
            color="var(--series-1)"
          />
        )}
      </section>
      {drawn.length > 0 && (
        <section aria-label="Space" className="flex flex-col gap-1">
          <h3 className="text-sm font-semibold">Space</h3>
          <p role="status" data-testid="space-growth" className="text-sm">
            {spaceGrowth(points)}
          </p>
          {drawn.length > 1 && (
            <Chart
              points={drawn}
              title="Values held against items"
              of="space"
              name="Values held"
              color="var(--series-2)"
            />
          )}
        </section>
      )}
      <table className="w-full text-left text-sm tabular-nums">
        <caption className="sr-only">Steps and values held at each number of items</caption>
        <thead className="text-xs text-muted">
          <tr>
            {['Items', 'Steps', 'Per item', 'Held'].map((title) => (
              <th key={title} scope="col" className={cell}>
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {points.map((point) => (
            <tr key={point.items} data-testid="cost-size">
              <th scope="row" className={`${cell} font-medium`}>
                {count(point.items)}
              </th>
              <td className={cell}>{steps(point)}</td>
              <td className={cell}>{point.over ? '—' : +(point.steps / point.items).toFixed(1)}</td>
              <td className={cell}>{point.over ? '—' : count(point.space)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}

export function CostPanel() {
  const result = useCostStore((state) => state.result)
  const running = useCostStore((state) => state.running)

  return (
    <>
      <p className="text-sm text-muted">
        Runs your canvas with 10 to 1,000 values in Input and counts the steps (time) and the values
        held (space), to show how both grow. The values are made up, the same every time.
      </p>
      <button
        type="button"
        className={`${runButton} self-start`}
        disabled={running}
        onClick={() => void useCostStore.getState().measure()}
      >
        {running ? 'Measuring…' : 'Measure the cost'}
      </button>
      {result?.problem && (
        <p role="alert" className="text-sm break-words text-fail">
          {result.problem}
        </p>
      )}
      {result && !result.problem && <Measured points={result.points} />}
      <details className="text-sm">
        <summary className="cursor-pointer font-medium">What counts as a step</summary>
        <ul className="mt-1 list-disc pl-4 text-muted">
          <li>A value moving along a wire.</li>
          <li>Something done to a block, such as a push or a look in a map.</li>
          <li>In a tree, each node passed on the way down.</li>
          <li>A turn of a loop in your code, and a call of a function you wrote.</li>
          <li>
            Each item that <code>includes</code>, <code>indexOf</code>, <code>sort</code> and the
            like go through.
          </li>
        </ul>
        <p className="mt-1 text-muted">
          In a load test, each step is taken to cost about 1 µs of a server’s time (estimate).
        </p>
      </details>
      <details className="text-sm">
        <summary className="cursor-pointer font-medium">What counts as space</summary>
        <ul className="mt-1 list-disc pl-4 text-muted">
          <li>Values held in your data blocks.</li>
          <li>Variables a Code block keeps, with everything in their lists, maps and sets.</li>
          <li>The most held at once is what counts.</li>
          <li>
            Not counted: Input, Output, lists made and thrown away in one run of your code, and how
            deep a function calls itself.
          </li>
        </ul>
      </details>
    </>
  )
}
