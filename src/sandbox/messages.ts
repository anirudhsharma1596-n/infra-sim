// What the sandbox sends back. The learner's code shares the worker, so the app
// trusts none of it and checks every message.
import { z } from 'zod'
import { componentTypes } from '../catalog/types.ts'
import { resultShape } from '../dsa/engine/schema.ts'
import type { Visit } from '../engine/load/types.ts'
import { MAX_DATA } from '../engine/logic/moves.ts'
import type { Call } from '../engine/logic/types.ts'

const responseSchema = z.object({ status: z.number(), body: z.unknown() })

const chargeSchema = z.object({
  order: z.string().optional(),
  amount: z.number().optional(),
  result: z.enum(['paid', 'declined', 'repeat', 'failed']),
  key: z.string().optional(),
  again: z.boolean().optional(),
  lost: z.boolean().optional(),
})

const callSchema: z.ZodType<Call> = z.lazy(() =>
  z.object({
    component: z.string(),
    type: z.enum(componentTypes),
    op: z.string().optional(),
    key: z.string().optional(),
    status: z.number(),
    startMs: z.number(),
    endMs: z.number(),
    calls: z.array(callSchema),
    memory: z.array(z.object({ key: z.string(), hit: z.boolean() })),
    rejected: z.boolean().optional(),
    repeat: z.boolean().optional(),
    via: z.string().optional(),
    blocked: z.boolean().optional(),
    tokens: z.number().min(0).optional(),
    choice: z
      .object({ tool: z.string().optional(), words: z.array(z.string()).max(1000) })
      .optional(),
    verdict: z.boolean().optional(),
    approval: z.enum(['yes', 'no']).optional(),
    after: z.boolean().optional(),
    timedOut: z.boolean().optional(),
    charge: chargeSchema.optional(),
  }),
)

const errorSchema = z.object({
  component: z.string(),
  line: z.number().nullable(),
  message: z.string(),
})

const moveSchema = z.object({
  kind: z.enum(['send', 'answer', 'person']),
  from: z.string(),
  to: z.string(),
  data: z.string().max(MAX_DATA + 1),
  status: z.number().optional(),
  call: z.number().optional(),
  atMs: z.number(),
  after: z.boolean().optional(),
})

const oneRunSchema = z.object({
  response: responseSchema.nullable(),
  trace: callSchema,
  timeMs: z.number(),
  error: errorSchema.nullable(),
  /** Everything sent and answered. */
  moves: z.array(moveSchema).max(1000).optional(),
})

const runSchema = oneRunSchema.extend({
  /** What it came to once a person had answered. */
  later: responseSchema.optional(),
  /** Those sent at the same moment. */
  others: z.array(oneRunSchema).max(100).optional(),
  /** What stream readers did before it. */
  caughtUp: z.array(callSchema).max(200).optional(),
  /** What was sent down open connections. */
  pushed: z
    .array(z.object({ to: z.string(), data: z.unknown(), status: z.number() }))
    .max(500)
    .optional(),
})

const sideSchema = z.enum(['read', 'write'])

const visitSchema: z.ZodType<Visit> = z.lazy(() =>
  z.object({
    component: z.string(),
    side: sideSchema,
    rejected: z.boolean(),
    stages: z.array(z.array(visitSchema).max(200)).max(200),
    key: z.string().optional(),
    via: z.string().optional(),
    blocked: z.boolean().optional(),
    later: z.boolean().optional(),
    push: z.boolean().optional(),
    failed: z.boolean().optional(),
    tokens: z.number().min(0).optional(),
    took: z.boolean().optional(),
    again: z.boolean().optional(),
    keyed: z.boolean().optional(),
    error: z.boolean().optional(),
    repeat: z.boolean().optional(),
    after: z.boolean().optional(),
    timedOut: z.boolean().optional(),
    work: z
      .array(
        z.object({
          component: z.string(),
          items: z.number(),
          steps: z.number().min(0),
          over: z.boolean().optional(),
        }),
      )
      .max(200)
      .optional(),
  }),
)

const variantSchema = z.object({
  decisions: z
    .array(
      z.discriminatedUnion('kind', [
        z.object({
          kind: z.literal('call'),
          component: z.string(),
          side: sideSchema,
          ok: z.boolean(),
          key: z.string().optional(),
        }),
        z.object({ kind: z.literal('lookup'), group: z.string(), hit: z.boolean() }),
        z.object({
          kind: z.literal('chance'),
          component: z.string(),
          what: z.enum(['declined', 'lost', 'fails']),
          often: z.number().min(0).max(1).optional(),
          happened: z.boolean(),
        }),
      ]),
    )
    .max(16),
  root: visitSchema,
  ok: z.boolean(),
})

const profileSchema = z.object({
  name: z.string(),
  variants: z.array(variantSchema).min(1).max(128),
  groups: z
    .array(
      z.object({
        id: z.string(),
        holder: z.string(),
        inMemory: z.boolean(),
        key: z.string(),
        items: z.enum(['videos', 'users', 'items']).nullable(),
        ttlSeconds: z.number().nonnegative().nullable(),
        filled: z.boolean(),
      }),
    )
    .max(500),
  error: errorSchema.nullable(),
})

export const messageSchema = z.discriminatedUnion('type', [
  /** The sealed frame has loaded and can take the job. */
  z.object({ type: z.literal('ready') }),
  z.object({ type: z.literal('enter'), test: z.number(), component: z.string() }),
  z.object({ type: z.literal('done'), runs: z.array(runSchema) }),
  z.object({
    type: z.literal('profiled'),
    profiles: z.array(profileSchema).max(20),
    policies: z
      .object({
        efficiency: z.record(z.string(), z.number().min(0)),
        errors: z.array(errorSchema).max(200),
      })
      .optional(),
  }),
  /** Each lab checks the shape of its own answers. */
  z.object({
    type: z.literal('labbed'),
    answers: z.unknown(),
    error: errorSchema.nullable(),
  }),
  z.object({ type: z.literal('dsa'), ...resultShape }),
  z.object({ type: z.literal('crashed'), message: z.string() }),
])

export type SandboxMessage = z.infer<typeof messageSchema>
