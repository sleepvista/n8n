# GRAVEYARD.md

Dead ends, and why they died. Read this before re-enthusiastically rediscovering
one of them.

---

### Suppressing selector-shaped names inside the scanner

**Died:** it made `collectNodeReferences` drop `$('#row')` and `$('.cell')`
before any rule could see them, keyed purely on the shape of the name. The
scanner does not know which nodes exist, so the suppression could not be
conditioned on anything real — and a workflow with a node named `.env loader`
would have had a genuine broken reference silently discarded. Reporting green
because a finding was thrown away upstream is the worst failure this tool has.

**Instead:** the scanner reports every reference it finds, and `classify` in
`rules/node-references.ts` applies the jQuery heuristic only once a lookup has
confirmed no node bears the name. Corpus counts are unchanged, so the narrower
rule costs nothing.

---

### `String.raw` template literals for regex sources

**Died:** ESLint's `n8n-local-rules/no-unneeded-backticks` does not understand
tagged templates. Its autofix rewrote `` String.raw`\$\(...` `` into
`String.raw'\$\(...'`, which is a syntax error, and did so silently. The damage
only surfaced as a parse error on the *next* lint run.

**Instead:** plain regex literals (`/\$\(\s*(['"]).../g`), reset with
`pattern.lastIndex = 0` before each scan. Shorter, no escaping tax, no rule
conflict. Do not "clean this up" back into strings or `String.raw`.

---

### Computing ancestors over `main` connections only

**Died:** every AI sub-node became a false positive. A model or tool is the
*source* of its `ai_*` edge into the node that consumes it, so a `main`-only
reverse walk gives it an empty ancestor set, and any expression inside it looks
like it references a stranger. Same defect mirrored in reachability: forward
`main` traversal from triggers never reaches sub-nodes, so all of them looked
unreachable.

**Instead:** `ai_*` edges are traversed in the opposite direction to `main`
edges — a sub-node inherits the ancestors of the node it feeds. See `graph.ts`.

---

### Scanning sticky notes for node references

**Died:** sticky note `content` is documentation prose, and n8n's own tutorial
workflows quote expressions like `$('Number')` as examples. This produced 10 of
the first 17 `non-ancestor-reference` findings, all worthless.

**Instead:** presentational node types are filtered out before the reference
scan. Note the scan itself stays pure — the filtering happens at the call site
in `lint.ts`, so `collectNodeReferences` remains usable for other purposes such
as rename tooling, where sticky notes *would* matter.

---

### `pinned-data` as one finding per pinned node

**Died:** 1158 findings across 585 workflows, drowning every other rule in the
corpus report. The information was correct and the presentation made it useless.

**Instead:** one finding per workflow, naming up to five nodes and counting the
rest.

---

### `require.main === module` as the CLI entrypoint guard

**Died:** under Vitest's ESM transform there is no `require`, so importing
`cli.ts` to test `run()` blew up before any test executed.

**Instead:** `cli.ts` exports a pure `run(argv): number` with no side effects,
and a two-line `bin.ts` holds the shebang and `process.exit`. `package.json`
points `bin` at `dist/bin.js`. Fully testable, no environment sniffing.

---

### Supporting `$node.SomeName` dot syntax

**Not attempted, deliberately.** The three quoted forms (`$('X')`,
`$node["X"]`, `$items('X')`) are unambiguous. Bare-identifier dot access on
`$node` is deprecated, only works for names that happen to be valid
identifiers, and adds a false-positive surface for any code with a `$node`
variable. **Reverse if** the corpus turns up real workflows using it — nothing
in ~1000 committed workflows did.
