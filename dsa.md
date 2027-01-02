# DSA Lab: requirements and working

## 1. Goal

A learner builds a solution to a coding problem on a blank canvas. Each data structure is a block. The learner connects blocks, writes code in them, runs it, and watches real values move from block to block.

## 2. Requirements

| # | Requirement | In the prototype |
|---|-------------|------------------|
| R1 | Core blocks: queue, map, list, array, graph, tree (binary tree and BST) | Done. Stack and a plain Code block are also added |
| R2 | Start with a blank canvas, like the infrastructure simulator | Done |
| R3 | Every block has an input and an output | Done |
| R4 | The learner connects blocks and writes code for each one | Done |
| R5 | Connectors show the data flowing through them | Done |
| R6 | On Run, show each step: a number leaves the queue, reaches the map, is stored in the list, as the code says | Done |
| R7 | Code such as `sum = sum + i` shows its values on that connection | Done |
| R8 | Use it to solve coding questions | Partly. See section 10 |

## 3. Screen and controls

- **Add blocks:** buttons above the canvas.
- **Connect:** tap a block's `out` dot, then tap the target block. Dragging from `out` to a block also works.
- **Move:** drag a block.
- **Edit:** tap a block to change its values and code, or delete it.
- **Remove a wire:** tap it, then tap Remove wire.
- **Run code:** plays the run. The button becomes Pause, Continue, then Run again.
- **Step:** one move at a time. **Reset:** back to the start.
- **Speed:** 1×, 2×, 0.5×.
- **Status line and "What happened":** describe each move in text.
- **Load an example** and **Clear canvas** (tap twice).
- The canvas is saved in the browser. It works on phones, in light and dark mode.

A block cannot connect to itself. One output can feed many blocks, and many outputs can feed one input. Changing code or values resets the run.

## 4. Blocks

| Block | What it does with an incoming value `i` | What it sends on its own |
|-------|------------------------------------------|--------------------------|
| Array | Adds it to the end | Its values, one at a time, left to right. **Data starts here** |
| Queue | Adds it to the back | The front value (first in, first out) |
| Stack | Adds it to the top | The top value (last in, first out) |
| Map | Counts it, then passes it on | Nothing |
| Linked list | Adds it to the end, then passes it on | Nothing |
| BST | Inserts it: smaller goes left, equal or larger goes right | All values in sorted order, after other input has ended |
| Binary tree | Inserts it level by level | All values in in-order, after other input has ended |
| Graph | Returns the neighbours of `i` not seen before | Nothing |
| Code | Runs the learner's logic | Nothing |

Default code in each block:

```js
// Array          Queue             Stack
array.push(i);    queue.push(i);    stack.push(i);

// Map
map.set(i, (map.get(i) || 0) + 1);
return i;

// Linked list
list.push(i);
return i;

// BST / Binary tree
bst.insert(i);    // tree.insert(i);

// Graph
seen.add(i);
const next = graph.neighbors(i).filter(n => !seen.has(n));
next.forEach(n => seen.add(n));
return next;

// Code (starting value: sum = 0)
sum = sum + i;
return i;
```

Starting inputs: Array takes comma-separated values (default `5, 3, 5, 8`). Graph takes undirected edges (default `A-B, A-C, B-D, C-D, C-E`).

## 5. How a run works

1. The whole run is calculated first, then played back as animation.
2. A block's code runs each time a value arrives. The value is `i`.
3. If nothing is travelling, the next value is released: first from an Array, then from a Queue or Stack, then from a BST or Binary tree. Blocks added earlier go first. Only blocks with an output wire release values.
4. So an Array fills a Queue first. The Queue then releases one value, which travels the whole path before the next one leaves.
5. `return x` sends `x` on every output wire. Returning an array sends each item separately. Returning nothing stops the value there.
6. The run ends when no block has anything left to send.

For each move, the screen shows:

1. The value travelling along the wire.
2. The target block lighting up and updating its contents.
3. A label on that wire, such as `queue.push(5)`, `map.set(5, 1)` or `sum = 0 + 5 = 5`. It shows up to three operations.

If there is no operation to show, the label says `passes on …`, `nothing new` (graph) or `stops here`.

## 6. Writing code

- The language is JavaScript.
- A block can use `i`, its own structure and its own variables.
- Variables keep their value between moves. Variables declared with `let` or `const` do not.
- Code blocks have a **Starting values** field. Any other assigned variable starts at 0.
- Simple one-line assignments (`=`, `+=`, `++`) show the calculation. Other changes show as `sum = 5 (was 0)`.
- Curly quotes from phone keyboards are converted to straight quotes.
- BST and Binary tree offer only `insert`. Graph offers `graph.neighbors(x)` and a `seen` set.

## 7. Examples and expected results

Use these as acceptance tests. All three passed in a desktop browser test at phone width.

| Example | Wiring | Expected result |
|---------|--------|-----------------|
| Sum | Array `5, 3, 5, 8` → Queue → Code → Map → Linked list | `sum = 21`; map `5:2, 3:1, 8:1`; list `5 → 3 → 5 → 8`; 16 moves |
| Graph search (BFS) | Array `A` → Queue → Graph → back to Queue; Queue → Linked list | list `A → B → C → D → E`; 15 moves |
| BST sort | Array `50, 30, 70, 20, 40` → BST → Linked list | list `20 → 30 → 40 → 50 → 70`; 10 moves |

## 8. Errors and limits

| Case | Message or behaviour |
|------|----------------------|
| No Array with values and an output | Asks the learner to add one |
| Code cannot be read | `Check the code in <block>:` plus the error |
| Error while running | Block name plus the error; the moves before it still play |
| Endless loop inside code | Stops after 2.5 seconds: "Timed out" |
| Endless flow between blocks | Stops after 300 moves |

## 9. Technical design

- One HTML file with plain JavaScript and no libraries.
- Blocks are HTML elements. Wires, labels and the moving value are SVG.
- Learner code runs in a Web Worker, away from the screen, so it can be stopped.
- The engine records a snapshot before and after each move. The player replays these.
- Saved data: blocks (type, position, code, values) and wires (from, to).

## 10. Known gaps

- A block cannot read another block's data. A Code block cannot call `map.get` on a Map block, so problems like two sum are not possible yet.
- The structures are ready-made. The learner does not build their insides. The linked list and queue are JavaScript arrays underneath.
- No search, delete or choice of tree traversal. No level-order output.
- No test cases that mark a solution right or wrong.
- Not yet tested on a real phone.

## 11. Proposed next steps (not yet agreed)

1. A second, dashed "use" wire, so a Code block can call a connected structure. Then two sum works.
2. Problems with test cases and pass or fail.
3. Let learners write the insides of a queue or BST insert.
4. More operations and blocks: search, delete, traversals, set, heap.
5. Watch three or four students use it without help.
