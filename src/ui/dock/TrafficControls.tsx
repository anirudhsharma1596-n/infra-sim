import { MAX_DURATION_S, MAX_RPS, type Project } from '../../engine/project.ts'
import { scenarioOf } from '../../scenarios/index.ts'
import { useDesignStore } from '../../store/designStore.ts'
import { NumberField } from '../NumberField.tsx'

const patterns: Record<Project['traffic']['pattern'], { label: string; hint: string }> = {
  steady: { label: 'Steady', hint: 'The peak rate for the whole run.' },
  ramp: { label: 'Ramp up', hint: 'From a tenth of the peak up to the peak.' },
  spike: { label: 'Spike', hint: '30% of the peak, jumping to the peak for the middle fifth.' },
}

export function TrafficControls() {
  const project = useDesignStore((state) => state.project)
  const { traffic } = project
  const { setTraffic } = useDesignStore.getState()
  const { requests } = scenarioOf(project).load
  const total = requests.reduce((sum, request) => sum + (traffic.mix[request.name] ?? 0), 0)

  return (
    <fieldset className="flex flex-wrap items-end gap-3">
      <legend className="sr-only">Traffic</legend>
      <NumberField
        label="Requests per second (peak)"
        value={traffic.rps}
        min={1}
        max={MAX_RPS}
        onChange={(rps) => setTraffic({ rps })}
      />
      {requests.map((request) => (
        <NumberField
          key={request.name}
          label={`${request.label} %`}
          value={Math.round((traffic.mix[request.name] ?? 0) * 1000) / 10}
          min={0}
          max={100}
          onChange={(share) => setTraffic({ mix: { ...traffic.mix, [request.name]: share / 100 } })}
        />
      ))}
      <NumberField
        label="Seconds"
        value={traffic.durationS}
        min={10}
        max={MAX_DURATION_S}
        onChange={(seconds) => setTraffic({ durationS: Math.round(seconds) })}
      />
      <label className="flex flex-col gap-0.5 text-xs text-muted">
        Pattern
        <select
          className="rounded-md border border-line bg-surface px-2 py-1 text-sm text-ink"
          value={traffic.pattern}
          onChange={(event) =>
            setTraffic({ pattern: event.target.value as Project['traffic']['pattern'] })
          }
        >
          {Object.entries(patterns).map(([value, { label }]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <NumberField
        label="Average requests/s (for cost)"
        value={traffic.averageRps}
        min={0}
        max={MAX_RPS}
        onChange={(averageRps) => setTraffic({ averageRps })}
      />
      <p className="basis-full text-xs text-muted">
        {patterns[traffic.pattern].hint}
        {Math.abs(total - 1) > 0.001 && ' The shares are scaled to add up to 100%.'}
      </p>
    </fieldset>
  )
}
