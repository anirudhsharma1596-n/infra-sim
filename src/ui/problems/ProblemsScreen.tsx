// The first screen: everything there is to work on, with the stars of each.
import { noProgress } from '../../engine/stars.ts'
import { solutions } from '../../scenarios/solutions.ts'
import { useProgressStore } from '../../store/progressStore.ts'
import { hrefOf } from '../nav/route.ts'
import { catalogue, type Problem } from '../nav/sections.ts'
import { StarRow } from '../StarRow.tsx'

function Card({ route, label, about }: Problem) {
  const progress = useProgressStore((state) => state.progress[route])

  return (
    <a
      href={hrefOf(route)}
      aria-labelledby={`${route}-name`}
      aria-describedby={`${route}-about`}
      className="flex h-full flex-col gap-1.5 rounded-xl border border-line bg-surface p-4 hover:border-ink"
    >
      <span id={`${route}-name`} className="font-semibold">
        {label}
      </span>
      <span id={`${route}-about`} className="text-sm text-muted">
        {about}
      </span>
      {/* Only the challenges with a worked answer give stars. */}
      {route in solutions && (
        <span className="mt-auto pt-1">
          <StarRow progress={progress ?? noProgress} />
        </span>
      )}
    </a>
  )
}

export function ProblemsScreen() {
  return (
    <main className="relative min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-4xl flex-col gap-8 px-4 py-6">
        <div className="flex flex-col gap-1">
          <h2 className="text-xl font-semibold">Problems</h2>
          <p className="text-sm text-muted">Pick one to work on. Your work on each is saved.</p>
        </div>
        {catalogue.map(({ title, problems }) => (
          <section key={title} aria-label={title} className="flex flex-col gap-3">
            <h3 className="text-sm font-semibold text-muted">{title}</h3>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {problems.map((problem) => (
                <li key={problem.route}>
                  <Card {...problem} />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </main>
  )
}
