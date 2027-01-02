import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

export interface Series {
  key: string
  name: string
  /** A colour token from index.css, so it follows the theme. */
  color: string
}

interface Props {
  title: string
  data: Record<string, number | null>[]
  series: Series[]
  format: (value: number) => string
  /** The second the canvas is showing, if a mark is wanted there. */
  second?: number
  /** What runs along the bottom: the data's key for it, and its name. */
  x?: string
  xName?: string
  height?: number
  max?: number
  /** Where to label the value axis, if not left to the library. */
  marks?: number[]
  /** The same for the axis along the bottom. */
  xMarks?: number[]
  limit?: { value: number; label: string }
}

const tick = { fill: 'var(--muted)', fontSize: 11 }

export function TimeChart({
  title,
  data,
  series,
  format,
  second,
  x = 'second',
  xName = 'Second',
  height = 160,
  max,
  marks,
  xMarks,
  limit,
}: Props) {
  return (
    <figure className="min-w-0">
      <figcaption className="text-xs font-semibold text-muted">{title}</figcaption>
      <ResponsiveContainer width="100%" height={height}>
        <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="var(--grid)" vertical={false} />
          <XAxis
            dataKey={x}
            type="number"
            domain={['dataMin', 'dataMax']}
            allowDecimals={false}
            ticks={xMarks}
            tick={tick}
            stroke="var(--grid)"
          />
          <YAxis
            width={52}
            tick={tick}
            stroke="var(--grid)"
            tickFormatter={format}
            domain={[0, max ?? 'auto']}
            ticks={marks}
          />
          <Tooltip
            formatter={(value) => format(Number(value))}
            labelFormatter={(label) => `${xName} ${String(label)}`}
            contentStyle={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
            labelStyle={{ color: 'var(--ink)' }}
            itemStyle={{ color: 'var(--ink)' }}
            isAnimationActive={false}
            // Keep the series in the order given, not sorted by name.
            itemSorter={() => 0}
          />
          {series.length > 1 && (
            <Legend
              itemSorter={null}
              iconType="plainline"
              wrapperStyle={{ fontSize: 12 }}
              formatter={(name) => <span style={{ color: 'var(--ink)' }}>{name}</span>}
            />
          )}
          {limit && (
            <ReferenceLine
              y={limit.value}
              stroke="var(--muted)"
              strokeDasharray="6 4"
              strokeWidth={1.5}
              label={{ value: limit.label, position: 'insideBottomRight', ...tick }}
            />
          )}
          {second !== undefined && <ReferenceLine x={second} stroke="var(--muted)" />}
          {series.map((item) => (
            <Line
              key={item.key}
              dataKey={item.key}
              name={item.name}
              stroke={item.color}
              strokeWidth={2}
              dot={false}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </figure>
  )
}
