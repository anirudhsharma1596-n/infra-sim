# System Sim (working name): requirements and tech stack

A browser app where a learner connects components into a system (streaming, e-commerce), writes code for some of them, changes real-world settings, and sees the effect on correctness, latency, errors, availability and cost.

## 0. Instructions for Claude Code

- Build one milestone at a time (section 11). Plan first, wait for approval, then build.
- A milestone is done only when its acceptance checks pass.
- Keep `src/engine` pure TypeScript with no UI imports. Write its tests first.
- **Never invent cloud limits or prices.** Take them from official AWS or Azure docs and store the source URL and date. If you can't, set `estimate: true` and show "estimate" in the UI.
- Use current stable versions of libraries and check their docs before using an API.
- Ask before adding a backend, a paid service or a new major dependency.
- If `reference/stream-lab-prototype.html` exists, use it as the behaviour reference for Milestone 2.
- After Milestone 0, save these rules in `CLAUDE.md`.

## 1. Product

**Users:** developers learning system design or preparing for interviews.

**Goals**
- Learn by changing a design and seeing the result.
- Connect code to numbers: a better cache algorithm must change the load on the database.
- Explain every failure in plain words ("Database throttled: 900 reads/s asked, 500 allowed").

**Not in v1:** real cloud deployment, accounts, collaboration, languages other than JavaScript, exact prediction of production performance.

**Assumptions (change if wrong):** desktop first, works on tablets; no login; no backend; free static hosting; AWS before Azure.

## 2. Core concepts

| Concept | Meaning |
|---|---|
| Component | A box on the canvas with settings, and code or built-in behaviour |
| Connection | A directed arrow. A component can call only what it points to |
| Scenario | A brief, starting design, tests and load targets |
| Logic run | Runs user code on a few requests. Checks correctness and records each request's path |
| Load run | A maths model that pushes heavy traffic along those paths |

## 3. User flow

1. Pick a scenario and a cloud provider.
2. Drag components onto the canvas and connect them.
3. Write code for the "your code" components.
4. Run the logic tests until they pass.
5. Set traffic, run the load test, read the metrics and bottlenecks.
6. Change settings, break things, compare with the previous run.

## 4. Functional requirements

### 4.1 Canvas
- FR-1 Add, move, delete and connect components. Undo and redo.
- FR-2 Click a component to see its help text, settings and code.
- FR-3 Block invalid connections and say why.
- FR-4 During a load run, colour each component by utilisation and animate traffic.

### 4.2 Component library

| Component | Settings | Effect | Phase |
|---|---|---|---|
| Virtual network | zones, public/private subnets | what can reach what; zone failure | 1 |
| Virtual machine / app server | instance type (vCPU, RAM), count, autoscale min/max, requests per instance | capacity, cost | 1 |
| Load balancer | algorithm, health check interval | load spread, failover | 1 |
| API gateway | rate limit, timeout | rejections | 1 |
| CDN | TTL, cache hit ratio | origin load, latency | 1 |
| Cache | memory, eviction policy, TTL, replicas | hit ratio | 1 |
| Object storage | stored GB, storage class | latency, cost | 1 |
| Key-value database | capacity mode, capacity units, item size, consistency | throttling, cost | 1 |
| AI model | latency, throughput limit, price per use | latency, fallback need | 1 |
| Serverless function | memory, timeout, concurrency limit | cold starts, throttling | 2 |
| PostgreSQL | size, read replicas, max connections, indexes | read/write capacity | 2 |
| MongoDB | replica set, shards, shard key, write concern | hot shards, durability | 2 |
| Cassandra | nodes, replication factor, consistency level | availability vs consistency | 2 |
| Queue | consumers, max length | smoothing spikes, lag | 2 |
| Event stream | partitions, consumers | throughput, ordering, lag | 3 |
| Consensus group | 3 or 5 nodes | tolerated failures, write latency | 3 |

RAM and CPU are settings on compute components, not separate boxes.

### 4.3 Providers

The same generic component shows the provider's name. **Each provider has its own settings, limits and prices.** Switching is not just a rename.

| Generic | AWS | Azure |
|---|---|---|
| Virtual network | VPC | Virtual Network |
| Virtual machine | EC2 | Virtual Machines |
| Function | Lambda | Functions |
| Object storage | S3 | Blob Storage |
| Key-value database | DynamoDB | Cosmos DB |
| Managed PostgreSQL | RDS for PostgreSQL | Azure Database for PostgreSQL |
| Managed Redis cache | ElastiCache | Azure Managed Redis |
| L7 load balancer | Application Load Balancer | Application Gateway |
| API gateway | API Gateway | API Management |
| CDN | CloudFront | Azure Front Door |
| Queue | SQS | Service Bus |
| Event stream | Kinesis Data Streams | Event Hubs |
| AI model | Bedrock | Microsoft Foundry models |

Use Azure Managed Redis, not Azure Cache for Redis (being retired), and Front Door, not the classic Azure CDN.

PostgreSQL, MongoDB and Cassandra keep their engine names on both providers.

### 4.4 Code and logic run
- FR-5 Contract: `handle(req, send, memory)` returns `{ status, body }`.
- FR-6 `send(componentId, message)` works only along a connection. Otherwise show a clear error.
- FR-7 Built-in components (database, cache, storage, AI) answer from scenario data.
- FR-8 Each test shows pass/fail, the reason, the path taken and simulated time.
- FR-9 Code errors name the component and line. Stop a run after 3 seconds.

### 4.5 Algorithm plug points (Phase 3)

The user writes the algorithm inside a component. The engine runs it on a generated sample and feeds the measurement into the load model.

| Plug point | Interface | Measured |
|---|---|---|
| Cache eviction (LRU, LFU) | `createCache(capacity)` returns `{ get(key), set(key, value) }` | hit ratio |
| Rate limiter | `createLimiter(limit, windowMs)` returns `{ allow(userId, nowMs) }` | allowed share, bursts |
| Load balancing | `pick(servers, req)` | load skew |
| Sharding / consistent hashing | `shardFor(key, shards)` | hot shards, keys moved on resize |

Use a seeded Zipf key distribution. If the sample key space is scaled down, scale cache capacity by the same ratio and label the result approximate. Later: Bloom filter, trie autocomplete.

### 4.6 Load run
- FR-10 Controls: requests per second, request mix, duration, pattern (steady, ramp, spike).
- FR-11 Metrics over time: throughput, p50/p95/p99 latency, error rate, utilisation, queue length, monthly cost.
- FR-12 Name the main bottleneck and why.
- FR-13 Compare two runs side by side.

### 4.7 Failure injection
Kill an instance, lose a zone, slow a component, expire the cache, take the AI model down. Can be triggered during a run.

### 4.8 Scenarios and saving
- FR-14 Scenarios are data plus tests, so new ones need no engine changes.
- FR-15 Autosave locally. Export and import a project as JSON.

## 5. Simulation model

**From logic run to load run:** the logic run records path variants per request type (for example cache hit and cache miss). Hit ratios set each variant's share. A component's arrival rate `λ` is the sum over all variants of rate × share × visits, reduced by upstream failures from the previous tick.

**Each 1-second tick, per component:**
- slots `c` = instances × requests per instance
- capacity `μ` = min(c / service time, provider limit)
- utilisation `ρ = λ / μ`
- backlog `B = max(0, B + λ − μ)`; anything above the queue limit is dropped
- wait: if `ρ < 1` and `B = 0`, use M/M/c (Erlang C, computed with the Erlang B recursion); otherwise `B / μ`

**Latency:** sample 1,000 journeys per tick. For each visit add a log-normal service time, a sampled wait and a network delay (larger across zones). A journey past its timeout counts as an error. Calls through a queue don't add to the user's wait.

**Availability:** parts in series multiply. `n` redundant copies give `1 − (1 − a)^n`, assuming independent failures.

**Cost per month:** instances × hourly price × 730, plus requests, storage and data transfer.

**Provider rules (examples, verify against docs before coding)**
- DynamoDB provisioned: 1 read unit = one strongly consistent read/s (or two eventually consistent) up to 4 KB. 1 write unit = one write/s up to 1 KB.
- Cosmos DB: capacity is in request units per second; a 1 KB point read costs 1 RU.
- Cassandra: quorum = floor(RF / 2) + 1. Reads see the latest write when R + W > RF.
- PostgreSQL: read replicas add read capacity only; writes go to the primary.

**Determinism:** all randomness uses a seed. Same project and seed give the same result.

## 6. Data model

```ts
type Provider = "aws" | "azure";

interface Fact {            // any limit, latency or price
  value: number;
  source: string | null;
  checkedOn: string | null;
  estimate: boolean;
}

interface NodeModel {
  slots: number;
  serviceMs: number;
  spread: number;           // log-normal sigma
  limitRps?: number;
  queueMax: number;
  availability: number;
  hourlyUsd: number;
  perMillionUsd: number;
}

interface ComponentDef {
  type: string;
  name: Record<Provider, string>;
  params: Record<Provider, ParamDef[]>;   // key, label, kind, default, min, max, unit
  runtime: "user-code" | "built-in";
  toModel(provider: Provider, values: Record<string, unknown>): NodeModel;
}

interface Project {
  version: 1;
  provider: Provider;
  seed: number;
  nodes: { id: string; type: string; x: number; y: number; params: object; code?: string }[];
  edges: { from: string; to: string }[];
  traffic: { rps: number; mix: Record<string, number> };
}
```

## 7. First scenario: streaming

**Components:** Users, API gateway*, CDN*, App server*, Cache, Database, Object storage, AI model (* = user writes code).

**Correct wiring:** Users→Gateway→App; Users→CDN→Storage; App→Cache, Database, AI.

**Requests:** `{path:"/catalog", token}`, `{path:"/video/7"}`, `{path:"/recommend", token}`

| # | Logic test | Pass when |
|---|---|---|
| 1 | No token | 401 and app server not called |
| 2 | First catalog load | 200, list from database |
| 3 | Second catalog load | 200, from cache, database not called |
| 4 | First video play | 200 via CDN from storage |
| 5 | Video replay | 200, storage not called |
| 6 | Recommendations | 200, history from database, list from AI |
| 7 | AI is down | 200 with fallback movie list |

**Default load challenge (editable):** 5,000 requests/s (60% video, 30% catalog, 10% recommendations), p99 under 500 ms, errors under 0.1%.

## 8. Tech stack

| Need | Choice | Why |
|---|---|---|
| Language | TypeScript, strict | safe model and catalog |
| App | React + Vite | no server needed |
| Canvas | React Flow (`@xyflow/react`) | nodes and connections ready made |
| State | Zustand | small, easy undo |
| Code editor | Monaco | autocomplete for `send` |
| Simulation | Web Worker | UI stays responsive |
| User code | Web Worker inside a sandboxed iframe | isolation |
| Charts | Recharts | simple time series |
| Styling | Tailwind CSS | fast, consistent |
| Validation | Zod | checks imported projects |
| Storage | IndexedDB (Dexie) | local saves |
| Tests | Vitest, Playwright | engine and user flows |
| Hosting | Vercel, Netlify or GitHub Pages | static |

Later, only if needed: Supabase (accounts, sharing), Pyodide (Python), PGlite (real Postgres in the browser).

## 9. Folder layout

```
src/
  engine/      logic/  load/  cost/  rng.ts
  catalog/     one file per component, facts/
  scenarios/   streaming/  ecommerce/
  sandbox/     iframe and worker
  ui/          canvas/  inspector/  editor/  charts/
  store/
tests/
```

## 10. Quality requirements

- **Speed:** a 10-minute simulated run finishes in under 2 seconds; 100 components stay smooth.
- **Security:** user code has no network access (CSP `connect-src 'none'`) and no access to app storage. Imported code is someone else's, so ask before running it.
- **Honesty:** label results as model estimates and list each number's source.
- **Accessibility:** keyboard use, and status shown by text or icon as well as colour.
- **Testing:** check the queue maths against known M/M/1 and M/M/c results.

## 11. Milestones

**Phase 1: streaming on AWS**

- [ ] **M0 Setup.** Vite, TypeScript, lint, tests. *Check:* build and tests pass.
- [ ] **M1 Canvas.** Components, connections, undo, save. *Check:* a design survives a reload.
- [ ] **M2 Code and logic run.** Sandbox and the 7 tests. *Check:* reference solution passes 7/7; an endless loop is stopped.
- [ ] **M3 Load engine.** Traffic controls and charts. *Check:* queue tests match theory; same seed, same output.
- [ ] **M4 AWS settings, failures, cost.** *Check:* adding a cache lowers database load; killing the only server causes errors; every number shows a source or "estimate".

Stop here and let a few people try it.

**Phase 2**
- [ ] **M5 Azure and databases.** *Check:* switching provider shows that provider's settings; Cassandra consistency changes what happens when a node dies.

**Phase 3**
- [ ] **M6 Algorithm plug points.** *Check:* LRU and a no-op cache give clearly different database load.
- [ ] **M7 E-commerce scenario** (browse, cart, order, payment queue). *Check:* added without engine changes, apart from new components.

## 12. Open questions

- Personal learning tool or public product?
- Is phone editing needed? If so, swap Monaco for CodeMirror.
- Should an AI tutor review designs? That needs a backend to hold the API key.
