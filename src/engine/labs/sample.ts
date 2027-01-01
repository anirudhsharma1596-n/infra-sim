// Made-up traffic for the labs: the same every time for the same seed.
import { createRng } from '../rng.ts'

/** Draws `length` names, the first far more often than the last. */
export function zipf(
  length: number,
  names: number,
  skew: number,
  seed: number,
  name: (index: number) => string,
): string[] {
  const upTo: number[] = []
  let total = 0
  for (let i = 0; i < names; i++) upTo.push((total += 1 / (i + 1) ** skew))

  const random = createRng(seed)
  return Array.from({ length }, () => {
    const at = random() * total
    let low = 0
    let high = names - 1
    while (low < high) {
      const middle = (low + high) >> 1
      if (upTo[middle]! < at) low = middle + 1
      else high = middle
    }
    return name(low)
  })
}
