// Where you are, in the header, and the way back to the Problems page.
import { useProgressStore } from '../../store/progressStore.ts'
import { StarRow } from '../StarRow.tsx'
import { hrefOf, type Route } from './route.ts'
import { catalogue } from './sections.ts'

export function Breadcrumb({ route }: { route: Route }) {
  const progress = useProgressStore((state) => state.progress[route])
  const label = catalogue.flatMap((group) => group.problems).find((p) => p.route === route)?.label

  return (
    <nav
      aria-label="Breadcrumb"
      className="flex min-w-0 items-center gap-2 border-l border-line pl-3 text-sm"
    >
      <a href={hrefOf('problems')} className="text-muted hover:text-ink hover:underline">
        Problems
      </a>
      <span aria-hidden="true" className="text-muted">
        /
      </span>
      <span aria-current="page" className="truncate font-medium">
        {label}
      </span>
      {progress?.tried && <StarRow progress={progress} />}
    </nav>
  )
}
