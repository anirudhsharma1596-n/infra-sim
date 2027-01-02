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
- `tsconfig.engine.json` checks `src/engine` and `src/dsa/engine` with no DOM types; ESLint blocks
  UI imports, `Math.random` and `Date.now` there.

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

- **The AI coach** (2027-01-01). The app finds the problems in a design and a real model only
  explains them; it never judges. The model is Gemma through Ollama on the learner's computer (free,
  no key), and must stay easy to swap for OpenAI. This is apart from the AI boxes on the canvas,
  which stay scripted.

## The wider plan (agreed 2027-01-01)

The app grows from one design exercise into a set of menus. The order replaces spec section 11
from M5 on.

- Cloud, Databases and AI Infra add boxes to one canvas, and they can all be wired together.
- System Design picks the challenge, which sets the tests and the traffic.
- Distributed Systems and DSA are algorithm labs: your code, tests and a picture of the result.
  Later an algorithm can run inside a box (a cache rule, a sharding function).
- Training (SFT, DPO, RLHF) will be lessons, not boxes.

Order, one step at a time:

1. Sidebar menu and the algorithm lab with consistent hashing. **Done 2027-01-01.**
2. Databases: PostgreSQL, MongoDB, Cassandra (the database half of M5; Azure comes later).
   **Done 2027-01-01.**
3. AI Infra on the canvas (LLM, embedding model, vector DB, tool, agent loop) and a blank canvas
   where the learner defines the requests. **Done 2027-01-01.**
4. More algorithms, then more challenges, training lessons and DSA. **Done 2027-01-01.**

AI models are simulated with scripted answers: no API key, no cost, the same result every run
(agreed 2027-01-01).

## How the menus and labs work

- `src/ui/nav/sections.ts` has the menus of boxes (`sections`) and the Problems page's cards
  (`catalogue`). Tests check that every component is in a menu and every lab and challenge has a
  card.
- Each menu of boxes has an icon colour (`--group-*` in `src/index.css`) and each component a
  Tabler icon (`src/ui/ComponentIcon.tsx`). The colour goes on the icon only, because a box's
  border shows how it is coping under load.
- The app starts on the Problems page (`#/`, and anything it doesn't know). The screen is in the
  address: canvases `#/streaming`, `#/shortener`, `#/shop`, `#/orders`, `#/tickets`, `#/clicks`,
  `#/payments`, `#/livechat`,
  `#/chatbot`, `#/blank`, labs `#/lab/<id>`.
- Only canvases have the menu of boxes, one line each. The way back is "Problems" or the title
  in the header. Browser tests move between screens with `open` in `tests/e2e/open.ts`.
- A lab is: a `defineLab` in `src/engine/labs` (what the code is asked and how it is judged,
  listed in `labs/index.ts`), a starter and answer in `src/labs`, a screen in `src/ui/lab`, and a
  line in `route.ts` and `sections.ts`. Lab code runs in the same sandbox and is saved apart from
  the design (`labs` table). Answers coming back from the sandbox are checked against the lab's
  schema.
- There are eleven labs: hashing, cache eviction, rate limiter, load balancing, thread pool,
  Bloom filter, autocomplete, top K, and the SFT, DPO and RLHF lessons. The lessons use a toy model with four
  scores (`labs/model.ts`); real RLHF samples answers and uses PPO, and the screen says so.
- Rings in the hashing lab are told apart by position and letter, not only colour.

## Status

- M0 setup and M1 canvas are done (2026-12-31).
- M2 code and logic run is done (2027-01-01).
- M3 load engine, traffic controls and charts are done (2027-01-01).
- M4 AWS settings, failures and cost are done (2027-01-01). The spec says to stop here and let a
  few people try it.
- Steps 1 to 4 of the wider plan are done (2027-01-01).
- Live runs are done (2027-01-01): change traffic, break things and add or remove app servers
  while a load run plays. Nothing further is agreed.
- The first AI problem, "Chatbot forgets", with a Chat tab, is done (2027-01-01).
- The AI coach (Coach tab, Gemma) is done (2027-01-01). Not built: chatting with it, OpenAI,
  and the coach in the labs.
- Three stars and Show solution on the four challenges are done (2027-01-01). No points or
  leaderboard for now.
- Cleaner screens, in three steps (2027-01-01), are done: the Problems page and a menu of
  boxes only; Goals and Help on the right, a new top bar, coloured tabs and buttons; the bottom
  panel closed until needed, resizable panels, and results first on the Load tab. Nothing further
  is agreed.
- Planned with the user on 2027-01-02, one step at a time:
  1. A payment provider you can play with. **Done 2027-01-02.**
  2. A "Charged twice" problem (retries and idempotency keys). **Done 2027-01-02.**
  3. Retries that hurt, and a circuit breaker box. **Done 2027-01-02.** That finishes the plan:
     nothing further is agreed.
  Left out: waiting between tries, users pressing again by themselves, and the provider calling
  back later.
- Left out of step 4: Raft and other consensus, running your sharding or rate-limit code inside
  boxes, and Azure.
- The Rate limiter box with four types is done (2027-01-02).
- Agreed next, one step at a time (2027-01-01):
  1. Notifications (Amazon SNS) and the "Order placed" problem. **Done 2027-01-01.**
  2. A "Thread pool" lab and a "Tickets oversold" problem (locks, race conditions). Goroutines
     are Go, which isn't supported, so the lab teaches the same idea and says how they differ.
     **Done 2027-01-02.**
  3. Kafka (Amazon MSK) and "Track every click" (partitions, consumer groups, replay).
     **Done 2027-01-02.**
  4. WebSocket (API Gateway) and "Live chat" (open connections, server push). **Done
     2027-01-02.** That finishes the list: nothing further is agreed.
- A DSA canvas, from `dsa.md` and the prototype in `references/`, planned with the user on
  2027-01-02 in four steps, built only when asked:
  1. The canvas: data blocks, Input and Output, played back move by move. **Done 2027-01-02.**
  2. A "uses" wire (so Code can call `map.get`) and test cases with pass or fail. **Done
     2027-01-02.**
  3. Save an algorithm as a component and use it on the infra canvas, inside the app server.
     **Done 2027-01-02.**
  4. A cost chart (steps against items), used in load runs. **Done 2027-01-02.** That finishes
     the plan: nothing further is agreed.
- AI agents, planned with the user on 2027-01-02, one step at a time, built only when asked:
  1. Named Tool boxes, picked by their descriptions. **Done 2027-01-02.**
  2. An Agent Loop box holding boxes, sequential: numbers give the order, the same number runs
     in parallel. **Done 2027-01-02.**
  3. Dynamic loops: the model picks, with max turns. Numbered boxes run first. **Done
     2027-01-02.**
  4. Supervisor (a loop in a loop) and handoff. **Done 2027-01-02.**
  5. A critic: "repeat until it passes". **Done 2027-01-02.**
  6. Failures and human approval. **Done 2027-01-02.** That finishes the plan.
- Trace, one request followed move by move, planned with the user on 2027-01-02:
  1. Record what each box gets and gives back, and list it in a Trace tab. **Done 2027-01-02.**
  2. Play it on the canvas. Connections stay as they are and the data flows over them; inside an
     Agent Loop, which has none drawn, the loop shows arrows made from the step numbers (the
     user's choice). **Done 2027-01-02.** That finishes the plan.
  Also asked for "later": a plain Yes/No choice for an LLM check.
- Code can be written in JavaScript or Python, everywhere code is written (2027-01-01). Java and
  Go were asked about and left out: Java would need a paid licence or a server.

## How the DSA canvas works

- Its own code is in `src/dsa` (engine, store, ui), with tests in `tests/dsa` and
  `tests/e2e/dsa.spec.ts`. The address is `#/dsa`. It shares the sandbox, code editor, theme and
  storage (the `dsa` table) and is apart from the design canvases, apart from what is saved as a
  component. JavaScript only.
- `src/dsa/engine` is pure TypeScript and never evaluates code itself. The sandbox worker runs
  `runDsa` and hands back every move, which `store/playStore.ts` plays. A change to code, values or
  wires clears the playback; moving a box does not.
- Data starts only at Input and ends at Output. A move is one value along one wire. When nothing is
  travelling, Input sends its next value; when it has none left, arrays, queues and stacks release
  theirs; then trees send theirs in order and Code blocks run "At the end".
- A block's code gets `i` and the block's helper (`queue.push`, `map.set`, `bst.insert` ...).
  `return` sends a value on (a list sends each); returning nothing stops it there. A name assigned
  without being declared is kept between values and shown on the box. The code is read with acorn,
  so words in comments and strings are never taken for variables.
- A stack also has `top`, `peek()` and `isEmpty()`, and a queue `front`, `peek()` and `isEmpty()`.
  A name that doesn't exist, such as `stack.size`, is `undefined` with no error, as in JavaScript.
- A run stops after 300 moves. Endless loops inside one block are stopped by the sandbox's time limit.
- A box's position is the middle of its top, so trees and graphs grow down and to both sides. Other
  boxes don't move out of the way: a very tall tree can cover the one below.
- A dashed "uses" wire (`Wire.uses`) goes from a Code block to a data block, from the Code block's
  side dot or a tick in its panel. No values travel on it. The code calls the block by its id
  (`map`, `stack2`), with the same functions that block's own code has.
- A move records what the running code did to each block it uses (`step.used`), shown on the
  dashed wire. Reads (`get`, `has`, `top`, `front`, `peek()`, `neighbors`) are noted only for
  used blocks.
- Test cases (`DsaDesign.tests`) are values for the first Input and what should reach the first
  Output, in order. `engine/check.ts` runs each on a fresh canvas; a test that errors or doesn't
  stop fails. Every example's tests are checked by a unit test. Results are cleared by any change
  to code, values, wires or tests.
- Not built: Python, export and import, and phone screens. A test can't change a Code block's
  starting values or feed a second Input.

## How DSA components work

- The DSA canvas's "Save" tab saves it under a name (it needs an Input and an Output) in the
  `components` table (`dsa/store/componentStore.ts`). The same name replaces it. Infra canvases
  list them under "DSA components", in the AI menu's colour.
- The box is `algorithm` (id `algo`). It holds a copy of its own (`ProjectNode.algorithm`), so a
  project file works elsewhere. When a saved one of the same name differs, the box offers "Use
  the new version", which is an undo step. Only boxes that run your code can call it.
- `send('algo', [2, 7, 11])` puts the list (or one number or word) into the first Input in place
  of its own values and answers 200 with what reached the first Output. Up to 1,000 values and
  10,000 moves. A mistake in a block answers 500 and names the block and line. Starting values,
  such as `target = 9`, are as saved.
- It is code inside the server that calls (`engine/logic/algorithm.ts`): no price of its own,
  no AWS promise, and no network rules. Each call starts empty, unless "Keeps its data between
  calls" is on: then each server has its own, lost on a restart. Load runs count its time (see
  "How the cost of an algorithm works").
- Its blocks are JavaScript, also when the design's code is Python.
- An algorithm from a file needs a yes before it runs, like code. The Code tab shows it, to
  read only. Undo keeps that mark with the algorithm it belongs to.
- Not built: running it as a service of its own (shared data, costs money), export and import of
  saved components, and renaming (a new name saves a second one).

## How the cost of an algorithm works

- A step is a value moving along a wire, something done to a block (a tree insert adds the nodes
  passed, `neighbors` the neighbours), a turn of a loop, a call of a function written in the
  code, or an item walked past by `includes`, `indexOf`, `join`, `slice`, `sort`, spread and the
  like. The code is rewritten to count (`counting` in `dsa/engine/source.ts`), only when
  measuring. Nothing is timed, so it comes out the same every time.
- `dsa/engine/cost.ts` measures 10 to 1,000 made-up values (seeded; Input's own words where it
  holds words), stops at 2,000,000 steps, and says how it grows in a sentence. The DSA canvas's
  "Cost" tab runs it in the sandbox and charts it.
- For load runs the profile measures each algorithm once, on the box's "Items in each call, in
  the load test" (1,000 by default, fixed for stars), and notes it on the visit that runs it
  (`Visit.work`). What the code really sends doesn't matter there, only that the call worked.
- A step costs about 1 µs (`stepMs`, an estimate). It is all computing, so a place on an app
  server is held for the longer of the request's own time and the work × requests at once per
  vCPU (`load/work.ts`). That feeds queueing, Auto Scaling and the monthly bill. Lambda pays for
  the longer run, and a gateway or CDN only gets slower.
- The Load tab says what each call costs the box that runs it.
- The Cost tab also shows space: the most values held at once in data blocks and kept variables,
  with everything in their lists, maps and sets. Not counted: Input, Output, lists made and
  thrown away within one run of the code, and recursion depth.
- A drawn tree holds 500 values; one only being measured or called holds 1,000, as a call does.
- Not modelled: memory in load runs, Python or a faster language, and a cost that changes
  with "Keeps its data between calls" as the data grows.

## How the Big O hovers work

- The textbook time and space of each block and operation, with why and what is counted, are
  written in `dsa/engine/complexity.ts`. A test runs each operation and checks that the steps
  counted agree, so change both together.
- They show from the menu of blocks and the "Big O" tag on a box (`dsa/ui/CostHint.tsx`), and by
  pointing at a word in a block's code (`costAt`, which reads tokens, so strings and comments
  say nothing).
- They describe each part, not the learner's whole code: that is what the Cost tab measures, on
  made-up values, so it shows the usual case and not the worst.

## How Python works

- MicroPython (MIT) runs in the same sandbox as JavaScript. The sandbox has no network, so the app
  fetches it (about 560 KB, only for a Python run) and hands it over (`src/sandbox/pythonFiles.ts`).
- `src/sandbox/python.ts` and `prelude.py` make the same functions `compile.ts` does, so the engine
  can't tell them apart. A handler runs a step at a time: each `await send(...)` goes back to
  JavaScript, so Python is never called while it is busy. `asyncio.gather` is ours; MicroPython's
  own asyncio runs on real time and must not be used.
- Each design has a language (`Project.language`), and each component keeps `code` and `python`
  apart. Labs use the language picked last and save Python under `<lab>:python`.
- Lab functions are written the Python way (`create_cache`); `src/ui/codeNames.ts` does the same for
  names and messages shown on screen.
- A new component, challenge or lab needs starting code and a worked answer in both languages.
  `tests/sandbox` checks that the two behave alike.
- MicroPython is not the usual Python: `dict` doesn't keep insertion order, recursion stops
  somewhere past 100 calls, and `[::-1]`, `[*a]`, `{**a}`, `match`, `dataclasses` and `bisect` are
  missing. If that gets in the way, Pyodide is the full Python, at about 14 MB.
- Python gets 10 s before it is stopped (JavaScript 3 s): it is several times slower in the browser.

## How buttons, tabs and the right panel work

- Every button takes its classes from `src/ui/buttons.ts`, by what it does: `primary`, `run`,
  `live`, `gold` (stars), `good` (adds or fixes), `danger`, and plain `button`. Don't add Tailwind
  colour or border classes on top of one; make a new kind there.
- Panel tabs are `src/ui/Tab.tsx`, each with its own icon colour. The colours are roles in
  `src/index.css`, checked for contrast in both themes.
- The right panel has Goals, Help and, when one box is selected, a tab for it
  (`store/panelStore.ts`). "Check my stars" is in the top bar and switches to Goals.
- Import and Export are in the top bar's ⋯ menu.
- The bottom panel starts closed (the chatbot opens it for its chat). A box's code opens from
  "Edit its code", the Code tab or a double click, not a single click.
- Both panels are resized by `src/ui/Resizer.tsx`, by pointer or arrow keys; sizes are kept in
  the browser (`store/layoutStore.ts`). The canvas keeps its centre when its size changes.
- On the Load tab the verdict and results come first. Traffic and failures fold away once there
  are results; browser tests unfold them with `openTraffic` in `tests/e2e/open.ts`.

## How challenges work

- Each is a `Scenario` in `src/scenarios/<name>` with tests, data, starter code, traffic, a
  budget (`budgetUsd`) and a worked `solution.ts`. The shop (id `shop`) is in `scenarios/ecommerce`.
- `requestNotes` is the list of requests in the description. `consumerCode` is the starting code
  for an app server that a queue points to (`codeFor` in `src/engine/logic/job.ts`).
- `examples/*-solution.json` are the worked solutions as project files, kept in step by a test.
- How many links, users and products there are is made up.

## How stars work

- ★ the tests pass; ★★ every target is met in the load test; ★★★ after losing any one zone the
  targets are met again within 2 minutes, and the monthly cost is within the budget. Each needs
  the one before (agreed 2027-01-01).
- The rules are `src/engine/stars.ts` (`judgeStars`); `store/starsStore.ts` gives it the sandbox
  and the load worker.
- `judgedProject` swaps in the challenge's own traffic, no failures, and for `fixedSettings`
  (answer time, reply length, data size and the like) what the challenge's starting design says,
  or else the defaults, so they can't be dialled down to earn a star. A new setting of that kind
  must be added there.
- The zone is lost at 30 s and stays lost. Seconds from 150 on are judged, each zone in turn.
  Auto Scaling is too slow (about 3 min, an estimate), so the spare servers must be running.
- Budgets are made up: about 15% over the worked answer. In streaming, the CDN and the LLM are
  nearly all of the bill.
- Every worked answer (`scenarios/solutions.ts`) must earn 3 stars (`tests/engine/stars.test.ts`).
  A change to prices, limits or defaults can break one.
- Best stars are in the `progress` table, apart from designs. Show solution opens after one
  check; stars first earned after that are marked with an eye.
- The worked streaming answer runs 4 app servers. Browser tests about load, cost and databases
  use the two-server design from `tests/e2e/twoServers.ts`.
- The blank canvas has no stars.

## How the rate limiter works

- `rate-limiter` (idPrefix `limiter`) is a `forward` box with one target. It runs on two of your
  own `t3.small` servers, as AWS has no such box. A refused request gets 429.
- Its four types are one setting (`algorithm`), listed in `catalog/rateLimiter.ts`. In the menu it
  opens into them (`typesOf` in `ui/nav/sections.ts`). A new box with types goes there too.
- The load maths is `engine/load/limiter.ts`, one step a second, so windows are whole seconds
  (2–60). In tests it only passes requests on.
- A leaky bucket sends on what leaves the line, not what has just arrived: `countVisits` notes the
  limiters a call passed (`behind`), and `flows` scales what is behind them.
- A sliding window is the exact kind, so under a long flood it lets traffic through in jumps, as
  a fixed one does. They differ where a burst crosses two windows. A token bucket starts full.
- A limiter at over 100% is holding requests back, not overloaded: `NodeTick.limit` says so to the
  canvas, stars and coach.
- Not modelled: the limiter running out of room itself, its two servers sharing a count (real ones
  keep it in Redis), limits per user, and clients trying again after a 429.
- Agreed 2027-01-02: this before Kafka. A fifth type running the Rate limiter lab's code, and
  types for other boxes, were mentioned for later but not agreed.
- Estimates: 1 ms a request, and running two servers.

## How the queue works

- `queue` is Amazon SQS and `payment` is a provider outside AWS, which takes about 1.5 s. A queue
  has one consumer. Sending returns 202 at once.
- In tests, messages are delivered after Users gets the answer. A consumer that answers with an
  error leaves the message to be tried again.
- In load runs the queue is drained at "messages handled at once" ÷ message time. What happens
  after the queue is not part of the user's latency or availability.
- Cost is three SQS requests a message. The payment provider's own charges are not counted.
- Not modelled: dead-letter queues, ordering, duplicate delivery, batches.
- A server behind a queue asks for its messages, so one that has stopped gets none
  (`balancer.pull` in `catalog/setup.ts`).
- Estimates: time to send a message and to take a payment.

## How buying at the same time works

- A test may list more requests in `together`. They arrive at the same moment, and each runs on
  a server of its own (`world.apart()` in `logic/run.ts`): fresh code and memory, shared stores.
  So a lock in memory fails, as it would with several servers. What they answered is in
  `RequestRun.others`.
- Databases and the cache check and write in one step: `put` (or `set`) with `onlyIf` (`'missing'`,
  or the fields that must still be the same), `add` (a sum with a least value `min`) and `delete`.
  Refused is 409. Object storage takes them too, though it isn't listed there.
- "Tickets oversold" (`scenarios/tickets`) starts wired, with a checkout that oversells. The
  worked answer uses `add`; trying `onlyIf` again after a 409 earns 3 stars too; a lock kept in
  the database passes but costs more than the budget, for its two extra writes a buyer.
- Not modelled, and the Goals say so: in load runs buyers never get in each other's way, so a
  lock doesn't slow them and a clash is never tried again. Nor is DynamoDB's limit on one
  partition, or a lock whose holder stops.
- The "Thread pool" lab starts no threads: it tells the code when tasks arrive and finish. Its
  table of pool sizes is a simple formula (`tasksPerSecond`), not a measurement.

## How notifications work

- `notifications` (idPrefix `topic`) is Amazon SNS. Sending returns 202, and after Users is
  answered everything it points to (queues, app servers, functions) gets its own copy.
- In load runs a topic's visit is `push`: counted at once, but nobody waits for it. A queue is
  what holds a message; a server told straight away that can't take it loses it.
- SNS can't reach a server in a private subnet: it needs a queue between them.
- Cost: $0.50 per million published, $0.60 per million copies to your own servers, and nothing
  for copies to queues and functions. The real limit of 30,000 a second is modelled.
- `email-sms` is a provider outside AWS (`{ op: 'email' | 'sms', to, text }`), like `payment`.
  Its charges are not counted. SNS can really send both itself; the box's help says so.
- A challenge may set `load.maxQueueWaitS` (Order placed: 5 s). Then waiting messages are a
  target for the second and third stars, and the Load tab says so.
- Not modelled: SNS retries, filtering, message envelopes, FIFO topics, data transfer.
- Estimates: time to publish (15 ms) and to send an email or text (500 ms).

## How the payment provider works

- `payment` (id `pay`) is another company's, so its numbers are estimates. Settings: time to
  answer, cards declined, payments that fail, answers lost (all three in %, 0 by default) and
  payments a second allowed (5,000). Stars use what the challenge starts with
  (`fixedSettings`).
- Code sends `{ op: 'charge', order, amount, key }`. Declined is 402 `{ paid: false }`, failed is
  503 and takes nothing, a lost answer is 504 but the money is taken. The same `key` again is
  answered without taking more (that answer can be lost too); a key reused for another order or
  amount is 409. The logic is `engine/logic/payment.ts`.
- Tests list every charge under each result, and mark an order charged again. Without an `order`
  only a second go in the same request can be told. A test may script the provider
  (`test.provider`: declines, or what becomes of the first charges), and then the box's shares
  don't count. Other tests expect every payment to be taken; the Tests tab says so when it isn't.
- In load runs a profile forces each decline and lost answer, as it does hits and misses. A card
  declined and passed on as 402 is not an error. The results count customers charged, charged
  twice, and charged but told it failed. A message that isn't managed is counted as tried until
  it is, so without a key it is charged again.
- In load runs each request is a customer of its own, so two requests for one order (Pay pressed
  twice) are only seen in tests. Also not modelled: a lost answer taking longer than others (a
  timeout), waiting between tries, and the provider calling back.

## How "Charged twice" works

- `scenarios/payments` (id `payments`) starts wired: users, API gateway, app server, database and
  payment provider. The checkout tries three times with no key, so it asks again after a "no"
  and takes money twice (tests 2, 4 and 5 fail).
- The worked answer sends the order as the key, stops at 200 or 402, and adds a load balancer
  and a second zone. A key made from the user, or a new one for each try, fails a test.
- Its payment box starts at 1% failing and 2% lost (made up). The load test uses the box; all
  seven tests script the provider themselves.
- `ScenarioLoad.chargesOnce` makes any double charge a missed target, for the Load tab and the
  second star. The coach reports double charges on any design.
- A payment box that fails some calls shows an amber "failing", not red.
- Pay pressed twice is only in the tests (two requests `together`).

## How retries and the circuit breaker work

- A try is the same message sent again to the same box, by the same code, after an answer of 500
  or more, 429 or 402. A new payment key still counts. The profile marks it (`Visit.repeat`,
  with everything below it), `NodeTick.repeats` counts them, and the Load tab shows tries per
  call. Queues giving a message out again are not counted.
- `circuit-breaker` (idPrefix `breaker`) is code inside the server that calls, not a box you
  run: no cost, no AWS promise, no time, and `network.ts` treats it as part of its caller. It has
  one arrow out. Code sends to `breaker` instead of the box behind it.
- The load maths is `engine/load/breaker.ts`, a step a second: it opens after a second in which
  the share of calls it let through that failed (500 or more, or 429) reaches the setting, stays
  open, then lets a few a second through, and closes if they work. Open answers 503 at once.
- It has to be a box: a breaker in the learner's code would pass the tests, but a load run can't
  follow what code remembers over time. In tests it only passes calls on.
- One answer, open or not, serves all of a request's calls, so retries add one path, not many.
- A breaker doesn't make failing requests succeed. It spares what is behind it, and the errors
  are the same for the user.
- In load runs a message that fails is tried again at once, so behind a queue an open breaker
  can show it refusing far more than users send. At AWS the message would wait first.
- Not modelled: a timeout on slow calls opening it, a breaker per server (here they share one),
  and waiting between tries.
- Defaults (50%, 10 s, 5 calls a second) are design choices, so stars don't fix them.

## How Kafka works

- `stream` (idPrefix `stream`, labelled "Kafka") is Amazon MSK with Standard brokers. Code sends
  it `{ key, value }` and gets 202 with `{ partition, offset }`. The same key goes to the same
  partition; without a key they are taken in turn.
- Every box it points to is a reader of its own (a consumer group) and gets every event, as
  `{ key, value, partition, offset }`, one at a time in each partition. An answer that isn't 2xx
  leaves the event and everything behind it in that partition, to be tried after a later request.
- In tests, readers catching up finish the partition with the newest event first, so code that
  needs an order across partitions fails (`engine/logic/stream.ts`).
- A test may have `before`: requests sent first (with things `down`), then components that lose
  what they held (`lost`), and `replay`, which sends every reader back to the start. It runs in a
  world of its own. What readers did while catching up is in `RequestRun.caughtUp`, and the
  test's own `down` still holds for it.
- In load runs each reader has its own backlog (`QueueSummary.reader`) and gets through
  partitions ÷ time for one event. A key that is the same for everyone uses only its partition.
  The brokers turn away events past what they can take. A reader's work isn't part of the
  user's latency.
- One partition is the default, as it is in Kafka.
- Cost is brokers by the hour and their disks. Copying between brokers is free.
- "Track every click" (`scenarios/clicks`) starts wired, counting while the user waits. The
  worked answer has one server counting (noting `partition:offset` so a second read isn't
  counted) and another emailing sales, with 60 partitions.
- The load samples all click the home page, so a key made from the page is one partition.
- Not modelled: reading in batches, how long events are kept (replay always has all of them),
  rebalancing, a producer sending twice, brokers stopping or a zone being lost, transactions.
  Noting an event and counting it are two writes, so a crash between them would count twice.
- Estimates: events a broker takes (AWS gives none for Standard brokers), 5 ms to add one, and
  the 99.9% promise (the SLA page only says credit starts below it).

## How the WebSocket works

- `websocket` (idPrefix `socket`) is an API Gateway WebSocket API. It passes everything Users
  sends to the one box it points to. Code sends to a user with
  `send('socket', { to: connection, data })`: 200, or 410 when the connection is gone.
- An arrow from a server back to it is a push (`isPush` in `engine/design.ts`): it makes no loop,
  and is drawn dashed under the boxes (`ui/canvas/PushEdge.tsx`).
- A connection opens only once `/connect` is answered 2xx (at AWS you can't send to it during
  `$connect` either), and `/disconnect` closes it before the code hears of it.
- In tests, `before.sent` may hold `{ dies: connection }` (gone with no goodbye) and
  `{ together: [...] }`. `apart: true` gives each request a server of its own. `run.pushed` lists
  every send tried.
- Databases take `addItem` and `removeItem` on a list, in one step.
- In load runs, a request's `before` connects a room first with the learner's own code, so the
  fan-out follows their keys. All the sends of one request share one "turned away" choice, and
  one turned away fails the request.
- The gateway is a rate limit, in and out together. Cost is per message and per connection
  minute. "People connected at once" is a setting, fixed for stars like the quota.
- "Live chat" (`scenarios/livechat`) starts wired, with each server remembering who connected.
  Most of the bill is messages.
- Not modelled: the quota of new connections a second, the idle and 2 hour limits, reconnect
  storms, messages over 32 KB, data sent to users, DynamoDB's limit on one item, and connections
  lost with a zone.
- Estimates: 5 ms to take or send a message, and the room size and traffic.

## How a cache runs your code

- The Cache setting "Eviction: Your code" uses the code from the cache eviction lab.
  `src/engine/load/policy.ts` tries it next to least recently used on a sample of keys, and the
  load run scales the calculated hit ratio by how the two compare. The results say approximate.

## How the databases work

- `database` (DynamoDB), `postgres` (RDS), `mongodb` and `cassandra` (your own EC2 servers) share
  the id prefix `db` and the `get`/`put` messages, so they can be swapped without editing code.
  `isDatabase` in `src/catalog/types.ts` is the one test for "is this a database".
- DynamoDB is a rate limit and turns the excess away. The other three have the `cluster` load
  model: they queue and slow down. Which servers are up is `src/engine/load/cluster.ts`.
- PostgreSQL: replicas add reads only, and the simulator sends reads to them by itself. The
  standby needs about 90 s, so a shorter failure never shows it take over. App servers beyond
  its connection limit are refused.
- MongoDB: reads and writes go to each shard's primary. A shard needs most of its copies up.
- Cassandra: a read asks as many copies as its consistency level, a write goes to every copy.
- A database key that is the same for every request (`catalog`) always goes to one shard or set
  of nodes; other keys are spread evenly. That is why more shards don't help a popular key.
- Stale reads (R + W ≤ RF, or replica lag) and lost writes (write concern 1) are warnings and
  event text only. They are not simulated.
- Like app servers and caches, new databases start in one zone, so losing it stops them all.
- Estimates: 4 requests at once per vCPU, read and write times, 2 ms to copy a write, 500 that
  can wait, disk price, and failover and election times (based on official pages).

## How the AI boxes work

- `ai-model` is now labelled "LLM"; its type and id prefix (`ai`) are unchanged. The others are
  `embedding-model`, `vector-db`, `agent` and `tool`.
- The LLM is scripted. Given `{ op: 'chat', messages, tools }` it asks for the offered tools one at
  a time, `toolCalls` times (counted from messages with role `tool`), then answers. Vectors are
  made up from the text and the vector DB holds sample passages. Settings that change an answer
  reach the sandbox as a node's `options` (`designOf`).
- `agent` and `tool` are the learner's code on Lambda, load model `function`: no queue, and room
  for concurrency ÷ run time. A run lasts as long as its own code plus what it waits for (taken
  from the sampled journeys of the second before), the excess is turned away, and a run over the
  time limit fails. Cost is per request and per GB-second.
- The vector DB is pgvector on RDS and uses the `cluster` model, like PostgreSQL. The index needs
  vectors × 1.1 × (4 × dimensions + 8 × 16) bytes; over 60% of memory, searches are 10× slower.
  Dimensions come from the design's embedding model.
- Functions are outside the virtual network rules, so Lambda's limits on connections to RDS are
  not modelled.
- Not built: real AI calls, judging answers, the chat growing with each loop, GPU servers.
- Estimates: time for agent and tool code, embedding and search times, tokens per text, passage
  size, the 60% and 10× above, and the time to add a vector.

## How Tool boxes work

- A tool may have a name, a description and inputs (on the project's node). Code calls it by its
  id. Naming it changes the id to match ("PDF generator" → `pdf-generator`) until the learner
  types an id of their own (`setName` in `engine/design.ts`).
- A new id is also written into arrows, failures and code, but in code only where it plainly
  means the box: `send('id', …)`, `tools` lists and comparisons with `.tool`
  (`engine/rename.ts`). Other strings, such as `role: 'tool'`, are left alone.
- Undo and redo change the id back in the current code, so typed code is kept. Description and
  inputs are typed, like code, so they aren't undo steps.
- Once any tool offered has a description, the scripted LLM picks by words
  (`engine/logic/pickTool.ts`): each tool sharing a word with the last question, in the order the
  question says them, once each. "Tools it asks for" then only matters at 0. With no
  description it asks in turn, as before. It matches words, not meaning. The Tests tab says what
  it picked and why.
- "Time the work takes" is added to the function's own time, in tests, load runs and the bill.
  Stars fix it. "Kind" (function, MCP server, another agent) is only a label.
- "All tool options" lists what OpenAI's Agents SDK offers (`catalog/toolOptions.ts`), marked
  works, partly or not yet. Change a mark when the app starts doing it.
- Not modelled: the model filling in inputs. Failing and approval are under "How failing steps
  and approval work".

## How the chatbot problem works

- `scenarios/chatbot` starts wired (Users, gateway, app server, LLM) with no database. The five
  tests are: it answers, remembers, remembers after a restart, keeps people apart, and answers a
  long chat sending at most 500 tokens. The 500 is this problem's rule, not a model's limit.
- The scripted model (`engine/logic/chat.ts`) learns only a name, a city and favourite things,
  from `user` and `system` messages. Asked to summarise, it lists those facts. It knows nothing
  it wasn't sent.
- A request's `restarted` lists component types whose memory and variables are emptied first.
- A chat call records `tokens` (characters ÷ 4, an estimate). With `ScenarioLoad.countsTokens`
  the cost of tokens sent comes from that, and the LLM's "Tokens sent per request" is hidden.
  Tokens returned are still a setting.
- A load request's `turns` says which turn of a chat is measured. It is the second here, so a
  summary made once isn't counted on every message; its occasional cost is left out.
- The Chat tab (`store/chatStore.ts`) runs the whole conversation again for each message, so it
  repeats exactly. Changing the design or the canvas clears it. It stops at 40 messages.

## How the coach works

- `engine/coach.ts` finds the problems: failed tests, customers charged twice, a box no request
  reaches, overload, a missed target, messages piling up, and as risks a nearly full box, one zone, a rarely used cache and
  risky settings. It uses only test and load results that match the design, and no live run.
- `coach/explain.ts` is what the model is asked, about the first six findings. It is given the
  challenge's notes, without which it suggested things that can't pass here. Code sent is capped,
  as Ollama reads only 4,096 tokens by default.
- `coach/model.ts` is the only place that names a model, and speaks `/chat/completions`, which
  Ollama and OpenAI both take. Ollama lets pages on localhost call it; a deployed site would need
  `OLLAMA_ORIGINS` and an Ollama on each visitor's computer.
- To use OpenAI: add a `ModelProvider` there (address, model, `extra`, `apiKey`) and set
  `provider`. Still to build for that: a field for the learner's own key, never saved in a project
  or the code, and saying on screen that the design and code leave the computer. Check OpenAI's
  docs for the model, its price, these settings and calls from a browser.
- Tests stand in for Ollama. Tried with the real `gemma4:12b` on 2027-01-01: six findings took
  about 16 s.

## How the blank canvas works

- The challenge is built from the project: `Project.requests` (name, path, what differs, body,
  expected status, p99 target) and `Project.records` (JSON the stores start with).
  `scenarioOf(project)` in `src/scenarios/index.ts` gives the challenge for either canvas; use it
  instead of importing `streaming`.
- The store holds the shown canvas and keeps the other in `parked`, each with its own undo. Both
  are saved, by scenario id. Run and load results are cleared when the canvas changes.
- `traffic.mix` is keyed by request name, so renaming a request moves its share.
- A request name must match `REQUEST_NAME`: the editor holds anything else back, because a saved
  project with a bad name would not load.
- "Load example" (`src/scenarios/blank/example.ts`) is one undo step that restores the whole
  canvas, requests included.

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

## How live runs work

- "Start live run" plays 600 s. The sandbox runs once; every change after that only works the load
  maths out again, all 600 s of it, from `input` + `failures` + `changes` (`src/store/loadStore.ts`).
- The canvas's lines move only while a run (live or finished) is playing. Stopped or paused,
  it still shows that second's numbers, with still lines.
- A change counts from the next second, and playing waits for the calculation, so a second that
  has been shown never changes. `tests/engine/live.test.ts` checks that earlier seconds stay
  exactly the same.
- Nothing later than the shown second may reach the screen: use `soFar` (`engine/load/soFar.ts`).
  Per request type, each `Tick` has its own p99, errors and pass or fail.
- Stop runs it once more with `untilS`, and that becomes the ordinary result, marked `live`.
- What is done while playing is not saved in the project. Editing the design or its traffic ends
  the run. Leaving the Load tab pauses it. Cost and availability are for the design as set up.
- Only app servers can be added or removed. A new one takes the same start time as Auto Scaling.

## How M3 works

- A load run has two steps. The sandbox runs each request type again and again, forcing each
  lookup to hit or miss and each call to be answered or turned away, to list the paths a request
  can take (`src/engine/load/profile.ts`, at most 128 per type). `runLoad` then does the maths over
  those paths in its own worker (`src/store/load.worker.ts`) and runs no learner code.
- Each second: arrivals, queues, then 1,000 sampled journeys. Wait is backlog over capacity plus
  M/M/c (load capped at 0.99). DynamoDB, the models and functions turn the excess away instead of
  queueing; DynamoDB has separate read and write limits. Error rate comes from the path shares, not the samples.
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

## How the Agent Loop works

- `agent-loop` (idPrefix `loop`, menu AI Infra) runs the Tool, LLM, Agent and Agent Loop boxes
  inside it (`engine/loop.ts`). Being inside is what counts: a box dragged or added onto the loop joins,
  one dragged out leaves, and one that can't be a step is put back with a message
  (`settleBoxes` in `engine/design.ts`). The loop grows downwards, pushing other boxes out of the
  way, and takes its boxes along when moved.
- A step has an arrow from the loop in `project.edges`, which is not drawn, so that `send`, load
  runs, cost and the coach work as usual. Drawing an arrow from a loop is refused. A file without
  those arrows gets them. The arrows seen inside a loop are not these (see "How the Trace works").
- A loop is dragged bigger or smaller by its bottom-right corner (`ui/canvas/LoopResize.tsx`),
  never smaller than its boxes need. Spare height goes between the rows and the boxes stay
  centred across, and what is beyond the right and bottom edges moves with them (`resizeLoop`).
  The node keeps `width` and `height` only when dragged. A double click or Enter fits it again;
  the arrow keys resize it too. It changes only the picture, so results stay current.
- Its code is written from the boxes and settings, in JavaScript or Python (`loopCode`), and is
  what runs: `codeFor` never reads code saved on the box. It shows, read only, on the Code tab.
- The setting "Who picks the next step" is "Your numbers" (`sequential`) or "The model"
  (`dynamic`). A box has `step`, its number in the first, and may have `first`, its number in
  the second. Both are kept when the type is changed.
- Your numbers: step 1 is given the request, each later step what the one before returned, and
  steps with the same number run at once, their answers passed on as a list.
- The model: boxes with a number run first, the same way. The one LLM without a number picks,
  and the other Tools and Agents without one are what it picks from. A picked box is given the
  request, and its answer goes back to the model. It stops at an answer, or fails with 500 after
  "Most turns" (5, our choice). With no deciding LLM, or two, the request fails and says why.
- A model is asked the request's `question`, with the step before as a system message. An answer
  of 300 or more from a step stops the loop, with `{ failed, because }`.
- The scripted model picks as it does for an Agent: by the words of tool descriptions, once each
  (`logic/pickTool.ts`). With no descriptions it asks in turn, "Tools it asks for" times.
- It is your code on Lambda, like an Agent: same price, settings and load model. A box is a step
  once per loop, so asking the LLM twice takes two LLM boxes.
- Loops go inside loops, to any depth: a supervisor is a loop whose model picks between other
  loops. Each is a Lambda of its own, so the outer one pays while it waits. A loop can't go
  inside itself or inside what it holds. A row with a loop in it is laid side by side.
- Agents and loops have a name and a description, as tools do, and the model picks them by it
  (`knownTools` in `logic/job.ts`). Naming a loop also changes the `loop` of the boxes in it.
- Handoff (`handoff` on an Agent or Agent Loop node, ticked where a model picks it): that box's
  answer is the loop's answer, and the model isn't asked again, so the rest of the question is
  left undone. In a loop run by numbers, or on a numbered box, it does nothing.
- One box of a loop may be its check (`critic` on the node: an LLM, Tool or Agent, not a loop).
  It has no number and runs after the others. "No" runs the whole loop again, with the reason as
  `req.feedback` (a model also gets it as a system message), up to "Most rounds" (3, our choice);
  then it fails with 500. A handed-over answer isn't checked. A loop with only its check fails.
- The check is sent `{ op: 'judge', question, answer, round }` and answers `{ pass }` or
  `{ pass: false, because }`. The scripted LLM can't judge: it says no "Times it says no" tries
  (1), then yes, and its tokens are counted. A Tool or Agent made the check starts with code that
  says yes (`checkerCode`); code it already has is kept. Tests say how each check judged.
- Every round is a run of all the boxes, so time and cost grow with each "no".
- "Load loop example", "Load dynamic example", "Load supervisor example" and "Load critic
  example" (`scenarios/blank`) are on the Requests tab.
- Not built: a model asking for several boxes at once, a model filling in a box's inputs,
  choosing what a step is given, and handing on the chat so far (a picked box is given the
  request). A round that only redoes what was wrong, and a check that is a loop, are not built.
  The 10 ms for the loop's own code is an estimate.

## How failing steps and approval work

- A Tool, an Agent or an LLM can be set to fail with 503: "Times it fails first" (per request,
  a script) or "Calls that fail (%)" (by chance, seeded). An LLM shows them only in a loop.
  Stars ignore both.
- A function (Tool, Agent, Agent Loop) past its "Time limit" answers 504, also in test runs.
  If its work alone is too long, its code doesn't run. A load run's own queues can still take a
  call past the limit, which fails the request and isn't handled by the loop.
- A step of a loop has `tries` (up to 5, on 500 or more and 429, with no waiting between),
  `goOn` and `approval` (`'yes'` or `'no'`, what the person answers) on its node. They are
  written into the loop's code, and go when the box leaves the loop. The check has only tries.
- When a step still fails the loop stops. With `goOn`, a loop run by numbers hands on
  `{ failed, because }` in place of its result, and a model that picks is told, and carries on.
- A box a person must allow: the user is answered 202 `{ waitingForApproval }` once nothing
  else is running, and the loop carries on after the answer (`RequestRun.later`). The engine
  does this when a loop calls the box (`logic/run.ts`), so it works in loops inside loops. A no
  is 403, and a model that picks is always told it and carries on. Trying the same call again
  doesn't ask twice.
- In load runs what runs after the answer (`Visit.after`) is done and paid for, but isn't part
  of the user's latency, and its failing doesn't fail the request.
- "Load approval example" (`scenarios/blank/approvalExample.ts`) is on the Requests tab.
- Not modelled: how long the person takes, who is asked and how, saving the run while it
  waits and what that costs, undoing what earlier steps did after a no, and waiting between
  tries.

## How the Trace works

- The engine notes each move as it happens (`RequestRun.moves`, `logic/run.ts`): a message, its
  answer, or a person's yes or no. Only in test runs, not load profiles. The data is JSON text,
  cut at 2,000 characters (`logic/moves.ts`), and `call` puts an answer with its message.
- `after` marks what happened once the user had an answer: queues, notifications, and what runs
  after a person's yes. The 202 while a person is asked is a move of its own.
- Every result has a Trace button; the tab is `ui/dock/TracePanel.tsx` and `store/traceStore.ts`.
- Only the first of requests sent together is followed. Events earlier requests left in Kafka,
  and a test's `before` part, aren't listed.
- MicroPython doesn't keep a dict's order, so Python data may show its keys in another order.
- The canvas plays the picked move: its data travels along a connection, an answer going back.
  Play, Pause and speed are in the Trace tab. It shows only while that tab is chosen and the run
  matches the design (`ui/canvas/useTraced.ts`); hiding the panel keeps it.
- An Agent Loop always shows arrows between its boxes, made from its numbers (`engine/flow.ts`):
  in, step to step, from the model to each box it may pick, to the check, "no" back to the start,
  and out (dashed). They are only a picture: not in `project.edges`, and can't be picked or
  deleted.
- `legsOf` says which arrows each move travels. What a step gives back waits at its box, with a
  note, until the next step is given it.
- Pointing at the data on the canvas, or at a box's note, opens all of it over the canvas at
  reading size (`ui/canvas/usePeek.tsx`). Playing waits while it is open.
- A push to a user is seen as far as the WebSocket: the hop to Users isn't a move.
- Not built: load and live runs, and what happens inside a box.

