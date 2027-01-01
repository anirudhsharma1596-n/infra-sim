import { hash, keys } from '../../engine/labs/hashing.ts'

const CENTER = 170
const INNER = 72
const LANE = 13
/** Degrees left open at the top, for the servers' letters. */
const GAP = 24

const angles = keys.map((key) => ((GAP / 2 + (hash(key) / 2 ** 32) * (360 - GAP)) * Math.PI) / 180)

/** A short line along the radius at this key's place on the circle. */
function tick(angle: number, from: number, to: number) {
  const point = (radius: number) =>
    `${(CENTER + Math.sin(angle) * radius).toFixed(1)} ${(CENTER - Math.cos(angle) * radius).toFixed(1)}`
  return `M${point(from)}L${point(to)}`
}

const marks = (wanted: (i: number) => boolean, from: number, to: number) =>
  angles.map((angle, i) => (wanted(i) ? tick(angle, from, to) : '')).join('')

interface Props {
  servers: string[]
  /** The server holding each key. */
  owners: string[]
  /** Which keys changed server with the last change, if there was one. */
  moved: boolean[] | null
}

/** Every key placed round a circle by its hash, with one ring for each server. */
export function KeyRing({ servers, owners, moved }: Props) {
  const outside = INNER + servers.length * LANE + 3
  const total = moved?.filter(Boolean).length

  return (
    <svg
      viewBox="0 0 340 340"
      role="img"
      aria-label={`${keys.length} keys round a circle, one ring for each of ${servers.length} servers${
        total === undefined ? '' : `. ${total} keys moved`
      }.`}
      className="w-full max-w-sm self-center"
    >
      {servers.map((server, lane) => {
        const from = INNER + lane * LANE
        const middle = from + (LANE - 2) / 2
        return (
          <g key={server}>
            <circle cx={CENTER} cy={CENTER} r={middle} fill="none" stroke="var(--line)" />
            <path
              d={marks((i) => owners[i] === server, from, from + LANE - 2)}
              stroke={`var(--series-${lane + 1})`}
              fill="none"
            >
              <title>{`Server ${server}: ${owners.filter((owner) => owner === server).length} keys`}</title>
            </path>
            <text
              x={CENTER}
              y={CENTER - middle}
              textAnchor="middle"
              dominantBaseline="central"
              className="fill-ink text-[11px] font-semibold"
            >
              {server}
            </text>
          </g>
        )
      })}
      {moved && (
        <path d={marks((i) => moved[i]!, outside, outside + 9)} stroke="var(--ink)" fill="none">
          <title>{`${total} keys moved`}</title>
        </path>
      )}
      <text x={CENTER} y={CENTER} textAnchor="middle" className="fill-muted text-xs">
        {total === undefined ? `${servers.length} servers` : `${total} moved`}
      </text>
    </svg>
  )
}
