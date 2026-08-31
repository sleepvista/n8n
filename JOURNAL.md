# JOURNAL.md

_Append-only. Newest entry at top._

---

## 2026-08-31 — Built `@n8n/workflow-lint` from nothing

**Done.** A new workspace package, `packages/@n8n/workflow-lint`: a
zero-runtime-dependency static analyser for n8n workflow JSON. Eleven rules, a
graph layer (ancestry, trigger reachability, Kosaraju cycle detection), an
expression scanner, a library API, and a CLI. 70 unit tests, plus a corpus
script that runs every rule over the ~1000 workflow JSONs committed to this
repo.

**Why this direction.** n8n workflows are JSON blobs whose most common failure
mode is invisible until runtime: an expression referencing a node that never
executes. The graph is right there in the file, so the check is cheap and purely
static. I picked `non-ancestor-reference` as the centrepiece because it is the
one a human genuinely cannot eyeball on a large canvas.

**Surprises, in the order they cost me time.**

1. **Sub-node edges run backwards.** In `connections`, a model or tool is the
   *source* of its `ai_*` edge into the agent that uses it — even though it runs
   *inside* that agent's execution. Naive ancestry therefore gave every attached
   tool an empty ancestor set, so every expression inside one looked broken, and
   forward reachability from triggers never reached them at all. Fix: follow
   `ai_*` edges in the opposite direction to `main` edges, for both ancestry and
   reachability. The symmetry is neat — the two traversals are exact mirrors.

2. **Sticky notes are full of example expressions.** 10 of the first 17
   `non-ancestor-reference` hits were prose inside `stickyNote` content, quoting
   `$('Number')` and friends as documentation. Sticky notes never execute.
   Excluding presentational nodes from the reference scan removed all 10.

3. **`$node["Self"].context["noItemsLeft"]` is legitimate.** All three
   `self-node-reference` hits in the corpus were a Loop Over Items node reading
   its *own* context — the documented way to get the `done` flag. This forced a
   genuinely better model: capture the accessor immediately following a
   reference, because `.params` and `.isExecuted` are served from the node's
   definition and never need it to have run, while `.item` / `.all()` do. That
   distinction is what separates a real finding from a false alarm, and I would
   not have found it without the corpus.

4. **n8n ships ground truth for this exact bug.**
   `packages/workflow/test/fixtures/WorkflowDataProxy/errors_workflow.json` has
   nodes literally named "Reference impossible with .item", "Reference
   impossible with .first()" and "NoPathBack". The linter flags all three
   statically. Finding the runtime's own test fixture for the error you are
   predicting is about as good a confirmation as static analysis gets.

5. **ESLint's autofix corrupted my source.** `no-unneeded-backticks` rewrote
   `` String.raw`\$\(...` `` into `String.raw'\$\(...'` — a tagged template with
   a string literal, which is a syntax error. The rule does not understand
   tagged templates. Silent, destructive, and only caught because the next lint
   run reported a parse error. Regex literals sidestep it entirely and read
   better anyway.

6. **A correct rule can still be unusable.** `pinned-data` at one finding per
   node produced 1158 findings across 585 workflows, swamping everything else.
   Same information, one finding per workflow: 585. Correctness and
   proportionality are different properties.

**Also real:** the linter found a genuine broken fixture —
`from_ai_multiple_items_workflow.json` declares connections from a trigger node
that is absent from its own `nodes` array — and four probable runtime bugs in
the AI-workflow-builder reference fixtures. See `OPEN.md`.

**Corpus baseline** (1023 workflows linted, 9 skipped as non-workflows):

| rule | count |
| --- | --- |
| `pinned-data` | 585 |
| `unreachable-node` | 131 |
| `unbounded-loop` | 11 |
| `missing-trigger` | 10 |
| `disabled-node-reference` | 9 |
| `non-ancestor-reference` | 7 |
| `dangling-connection` | 6 |
| `broken-node-reference` | 2 |

`unreachable-node`'s 131 are concentrated in synthetic SDK fixtures (76) and
Playwright test workflows (48), which really do contain disconnected nodes.
Judged correct rather than noisy, but it is the number to watch.
