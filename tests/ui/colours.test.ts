// A colour named in the code has to exist: a line drawn in one that doesn't is
// not drawn at all, and nothing says so.
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = new URL('../../src/', import.meta.url)
const text = (file: string) => readFileSync(new URL(file, source), 'utf8')

describe('colours used by name', () => {
  it('are all defined in index.css', () => {
    // What `@theme inline` names goes into the classes, and is no variable.
    const kept = text('index.css').replace(/@theme inline \{[^}]*\}/g, '')
    const defined = new Set(kept.match(/--[a-z0-9-]+(?=\s*:)/g))
    const used = readdirSync(source, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.(tsx?|css)$/.test(file))
      .flatMap((file) =>
        [...text(file).matchAll(/var\((--[a-z0-9-]+)\)/g)].map((found) => `${found[1]} in ${file}`),
      )

    expect(used.length).toBeGreaterThan(0)
    expect(used.filter((use) => !defined.has(use.split(' ')[0]!))).toEqual([])
  })
})
