# System Sim

A browser app where a learner wires components into a system, writes code for some of them and
sees the effect on correctness, latency, errors, availability and cost. The spec is
`system-sim-requirements.md`; where the decisions below differ from it, the decisions win.

## Rules

- Build one milestone at a time (spec section 11). Plan first, wait for approval, then build.
- A milestone is done only when its acceptance checks pass.
- Keep `src/engine` pure TypeScript with no UI imports. Write its tests first.
- **Never invent cloud limits or prices.** Take them from official AWS or Azure docs and store the
  source URL and date. If you can't, set `estimate: true` and show "estimate" in the UI.
- Use current stable versions of libraries and check their docs before using an API.
- Ask before adding a backend, a paid service or a new major dependency.
- If `reference/stream-lab-prototype.html` exists, use it as the behaviour reference for Milestone 2.

## Commands

- `npm run dev`: dev server on http://localhost:5173
- `npm test`: unit tests (Vitest), in `tests/`
- `npm run test:e2e`: browser tests (Playwright), in `tests/e2e/`
- `npm run lint`, `npm run build`
- `npm run check`: all of the above

## Tooling notes

- `tsc` is TypeScript 7. The `typescript` package is aliased to the TypeScript 6 API because
  typescript-eslint does not support 7 yet. Drop the alias once it does.
- `tsconfig.engine.json` checks `src/engine` with no DOM types; ESLint blocks UI imports,
  `Math.random` and `Date.now` there.

## Decisions (agreed 2026-12-31)

- **Latency targets are per request type.** Catalog and video: p99 under 500 ms. Recommendations
  get a looser target of their own (about 3 s).
- **Cache hit ratio comes from code plus settings.** The user's code decides whether caching
  happens; the ratio is calculated from cache size, TTL and traffic. It is not typed in by hand.
- **Code editor is CodeMirror 6**, not Monaco (replaces spec sections 8 and 12).
- **AWS cost and scope** (2027-01-01). us-east-1 on-demand prices, no free tier, and an average
  requests/s for monthly cost, separate from the test peak (500 by default). Zones are a setting
  on servers and caches, and the load balancer and virtual network are components.
- **Light and dark themes** (2026-12-31). Dark is grey, never black. Use the colour roles in
  `src/index.css` (`bg-page`, `bg-surface`, `border-line`, `text-ink`, `text-muted`), not fixed
  shades. The canvas, code editor and charts must follow the theme too.

## Status

- M0 setup and M1 canvas are done (2026-12-31).
- M2 code and logic run is done (2027-01-01).
- M3 load engine, traffic controls and charts are done (2027-01-01).
- M4 AWS settings, failures and cost are done (2027-01-01). The spec says to stop here and let a
  few people try it. M5 is not started.

## How M4 works

- Facts: AWS us-east-1 prices, limits and SLAs are in `src/catalog/facts/aws.ts`. Settings and
  their defaults are in `src/catalog/settings.ts`. `setupOf` in `src/catalog/setup.ts` turns a
  component's settings into its load model, monthly charges, SLA and the list of numbers shown.
- The default settings were chosen to keep M3's load results.
- New components: Load balancer (forwards, no code) and Virtual network (settings only, no
  arrows, one per design). Servers in a private subnet can only be called through a load
  balancer and need NAT or an endpoint to get out (`src/engine/network.ts`).
- Failures are set up before the run and stored in `Project.failures`, so a run repeats exactly.
  `src/engine/load/conditions.ts` applies them second by second, with health checks, Auto Scaling,
  cache failover and warm-up.
- Cost is at `traffic.averageRps` (not the test peak), 730 hours, no free tier
  (`src/engine/cost/cost.ts`). Availability is AWS's promise worked out along the request paths.
- `src/sandbox/messages.ts` drops any field it doesn't list. A new field on `Call`, `Visit` or a
  profile must be added there too; `tests/engine/sandboxMessages.test.ts` checks it.
- Estimates worth revisiting: NAT gateway price (no us-east-1 figure found), S3 latency (30 ms,
  while AWS says small files typically take 100–200 ms), response sizes, requests per vCPU,
  server start time.

## How M3 works

- A load run has two steps. The sandbox runs each request type again and again, forcing each
  lookup to hit or miss and each call to be answered or turned away, to list the paths a request
  can take (`src/engine/load/profile.ts`, at most 128 per type). `runLoad` then does the maths over
  those paths in its own worker (`src/store/load.worker.ts`) and runs no learner code.
- Each second: arrivals, queues, then 1,000 sampled journeys. Wait is backlog over capacity plus
  M/M/c (load capped at 0.99). The database and AI model turn the excess away instead of queueing,
  with separate read and write limits. Error rate comes from the path shares, not the samples.
- What is turned away never reaches the next component, so each second repeats until that
  settles. Requests that only joined a queue count as sent on in the same second, which can show
  as a one-second bump downstream.
- Cache hit ratios are calculated (Che approximation for size, rT/(1+rT) for TTL, Zipf
  popularity). Only `memory` and Cache lookups count.
- Sizes come from the component's settings (see M4) and the audience and response sizes from
  `src/scenarios/streaming/load.ts`, which are estimates.
- Tests and load runs share the yes needed for imported code (`src/store/reviewStore.ts`).
  Traffic changes are not undo steps, and undo keeps them.
- Chart colours in `src/index.css` were checked for contrast and colour blindness.

## How M2 works

- A component's code is `async function handle(req, send, memory)` returning `{ status, body }`.
  `await send("db", { op: "get", key })` follows an arrow; a component that is down returns 503
  and never throws. `memory` records hits and misses for the path taken.
- `src/engine/logic` runs requests on a virtual clock and never evaluates code itself. Real timers
  and network calls in learner code don't work.
- `src/sandbox`: a fresh iframe per run (`allow-scripts` only, CSP `connect-src 'none'`) holds a
  worker that evaluates the code; removed after 3 s. `plugins/sandboxRunner.ts` bundles the worker
  into the `virtual:sandbox-runner` string. The sandbox protects the app, not the score: code
  shares the worker with the engine, so it could fake its own results.
- Code from an imported file is marked `unreviewed` and needs a yes before it runs.
- Canvas undo keeps the code you have typed since; undoing an import restores the old code.
- Latencies in `src/catalog/facts` are estimates. `examples/streaming-solution.json` is the
  reference solution, kept in step by a unit test.

## How M1 works

- Each design has exactly one Users component, which can't be added or deleted.
- What a component may call is its `calls` list in `src/catalog`. Every design change goes through
  `src/engine/design.ts`, which also blocks self-links, duplicates and loops.
- Node ids are readable (`db`, `db2`) because user code will call components by id. Settings are
  stored per provider, and `Project` has `scenarioId`, `traffic.durationS` and `traffic.pattern`.
- `deleteElements` removals are applied in `onDelete`, so one delete is one undo step.
- Autosave skips drag frames. An unreadable save is copied aside before it is replaced.
