# AGENT.md

Read this first, then `OPEN.md`. Not to be confused with `AGENTS.md`, which is
n8n's own repo-wide guide and still applies to everything here.

## What this is

A creative-project thread inside the n8n monorepo. It builds
`packages/@n8n/workflow-lint`, a static analyser for n8n workflow JSON that
catches mistakes which otherwise only surface mid-execution. The centrepiece is
`non-ancestor-reference`: a `$('Node')` expression naming a node that never runs
before the node reading it, which parses fine, saves fine, and fails in
production with `Referenced node is unexecuted`.

## Invariants

- **No runtime dependencies.** Coupling to n8n is type-shaped only. The package
  must keep working with nothing but Node and a workflow JSON.
- **Never throw on bad input.** A malformed workflow yields findings, not a
  stack trace. The sole exception is an unknown rule id in the caller's options.
- **Rules are independently switchable** and each problem yields exactly one
  finding — the four reference rules must stay mutually exclusive.
- **`ai_*` sub-node edges are followed backwards relative to `main` edges.**
  Break this and every attached tool looks unreachable. See `GRAVEYARD.md`.
- **Validate against the corpus, not just unit tests.** Any rule change that
  moves the corpus counts needs eyes on the examples before it ships.

## Run it

```bash
cd packages/@n8n/workflow-lint
pnpm test && pnpm typecheck && pnpm lint && pnpm build
node dist/bin.js --no-color <workflow.json|directory>
node scripts/corpus-report.mjs [rule-id]   # ~1000 real workflows in this repo
```

## The other four files

- `OPEN.md` — the live question and the next concrete action. Read it second.
- `JOURNAL.md` — per session, newest first. The surprises are the payload.
- `GRAVEYARD.md` — dead ends and why they died. Read before "improving" things.
- `DECISIONS.md` — what was chosen, what was rejected, what would reverse it.
