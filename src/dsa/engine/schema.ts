// What is read back: a saved design, and a run sent out of the sandbox, which is
// trusted no more than the learner's code in it.
import { z } from 'zod'
import { blockKinds } from './types.ts'

const blockSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/i),
  kind: z.enum(blockKinds),
  x: z.number(),
  y: z.number(),
  code: z.string().max(100_000),
  atEnd: z.string().max(100_000),
  setting: z.string().max(10_000),
})

export const MAX_TESTS = 20

const wireSchema = z.object({ from: z.string(), to: z.string(), uses: z.boolean().optional() })
const testSchema = z.object({ input: z.string().max(10_000), expect: z.string().max(10_000) })

/** As long a name as a component may have. */
export const MAX_NAME = 40

const designShape = z.object({
  blocks: z.array(blockSchema).max(100),
  wires: z.array(wireSchema).max(500),
  tests: z.array(testSchema).max(MAX_TESTS).optional(),
  name: z.string().max(MAX_NAME).optional(),
})

/** Block ids are told apart, and every wire joins two blocks that are there. */
function sound({ blocks, wires }: z.infer<typeof designShape>) {
  const ids = new Set(blocks.map((block) => block.id))
  return ids.size === blocks.length && wires.every(({ from, to }) => ids.has(from) && ids.has(to))
}
const unsound = { message: 'A wire or a block id is wrong.' }

export const designSchema = designShape.refine(sound, unsound)

export const componentSchema = designShape
  .extend({ name: z.string().min(1).max(MAX_NAME) })
  .refine(sound, unsound)

const pairs = z.array(z.tuple([z.string(), z.string()])).max(200)
const child = z.number().int().min(0).max(1000).nullable()

const stateSchema = z.object({
  items: z.array(z.string()).max(200),
  sent: z.number().int().min(0),
  entries: pairs,
  tree: z.array(z.object({ value: z.string(), left: child, right: child })).max(500),
  seen: z.array(z.string()).max(200),
  vars: pairs,
})

const ops = z.array(z.string()).max(20)
const fresh = z.array(z.string()).max(1000)

const used = z.array(z.object({ block: z.string(), ops, fresh, state: stateSchema })).max(100)

const stepSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('move'),
    from: z.string(),
    to: z.string(),
    value: z.string(),
    ops,
    fresh,
    source: stateSchema,
    target: stateSchema,
    used,
  }),
  z.object({ kind: z.literal('end'), block: z.string(), ops, state: stateSchema, used }),
])

const error = z
  .object({
    block: z.string(),
    message: z.string(),
    line: z.number().nullable(),
    atEnd: z.boolean(),
    starting: z.boolean().optional(),
  })
  .nullable()

const testResult = z.object({
  passed: z.boolean(),
  got: z.array(z.string()).max(200),
  error,
  stopped: z.boolean(),
})

const costs = z.object({
  points: z
    .array(
      z.object({
        items: z.number(),
        steps: z.number(),
        space: z.number(),
        over: z.boolean().optional(),
      }),
    )
    .max(20),
  problem: z.string().nullable(),
})

export const resultShape = {
  steps: z.array(stepSchema).max(300),
  error,
  stopped: z.boolean(),
  tests: z.array(testResult).max(MAX_TESTS).optional(),
  cost: costs.optional(),
}
