// The share of requests that the provider's promises cover. Each component is
// either up or down, as one thing, and a request counts if some path through
// the learner's code still answers it. This is what AWS promises, not what was
// measured.
import type { RequestProfile } from '../load/types.ts'

/** Beyond this many components the rarest are taken to be up. */
const MAX_PARTS = 14

export function availability(
  profile: RequestProfile,
  promises: Record<string, number>,
  hits: Map<string, number>,
): number {
  const parts = [
    ...new Set(
      profile.variants.flatMap((variant) =>
        variant.decisions.flatMap((decision) =>
          decision.kind === 'call' && (promises[decision.component] ?? 1) < 1
            ? [decision.component]
            : [],
        ),
      ),
    ),
  ].slice(0, MAX_PARTS)

  let total = 0
  // Every way the parts can be up or down.
  for (let world = 0; world < 2 ** parts.length; world++) {
    const down = new Set(parts.filter((_, i) => world & (1 << i)))
    const chance = parts.reduce(
      (product, part) => product * (down.has(part) ? 1 - promises[part]! : promises[part]!),
      1,
    )

    let all = 0
    let answered = 0
    for (const variant of profile.variants) {
      let share = 1
      for (const decision of variant.decisions) {
        if (decision.kind === 'call') {
          if (decision.ok === down.has(decision.component)) share = 0
        } else if (decision.kind === 'chance') {
          // A card that is declined is no part of what AWS promises.
          if (decision.happened) share = 0
        } else {
          const hit = hits.get(decision.group) ?? 0
          share *= decision.hit ? hit : 1 - hit
        }
      }
      all += share
      if (variant.ok) answered += share
    }
    if (all > 0) total += (chance * answered) / all
  }
  return total
}
