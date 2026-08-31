# OPEN.md

_Overwritten each session. One question, one next action._

## Current question

The analyzer now exists twice — as `packages/@n8n/workflow-lint` here, and as a
Python port proposed to PreFlight on branch `claude/static-preflight-check`
(`sleepvista/preflight`). The Python side changes deploy behaviour and **has
never run against a live stack**. Does the static veto behave as designed on a
real instance, and does the analyzer hold up against definitions n8n actually
emits rather than hand-built test dicts?

This is the question because the port is not a library — it can now refuse a
deploy. On an instance with gate policy `block`, a candidate with a static error
is rejected even when a green replay exists for it. That is deliberate (a fixture
recorded on one trigger path proves nothing about an expression on another), but
it turns a deploy that used to succeed into a 409, and nothing has confirmed the
mechanism end to end. PreFlight's own precedent is explicit: a session that
cannot run the integration suite has finished only the part it could reach.

The unit evidence is strong — 392 tests pass, and both implementations produce
byte-identical counts across a 1023-workflow corpus (585 / 131 / 11 / 10 / 9 / 7
/ 6 / 2). The gap is entirely the live loop.

## Next concrete action

On a machine with a Docker daemon, bring up the PreFlight stack and run the
integration test that was written but never executed:

```bash
cd /path/to/preflight && docker compose up -d --build
cd api && PREFLIGHT_API_URL=http://localhost:8000 N8N_LIVE_URL=http://localhost:5678 \
  N8N_REGISTER_URL=http://n8n:5678 STUB_HOST=host.docker.internal \
  N8N_CLIENT_KEY_FILE=.local/seed-state/n8n-api-key \
  .venv/bin/python -m pytest tests/integration/test_lint_live.py -v -rs
```

Read `docs/WATCHPOINTS.md` first — the entry dated 2026-08-31 names the two
things to watch and what their failure looks like. The one most likely to be
wrong is a false `non-ancestor-reference` on an AI sub-node: the graph follows
`ai_*` edges backwards relative to `main` edges so a tool inherits the ancestors
of the node it serves, and real wiring is where that inversion gets tested. A
skip is not a pass — run with `-rs` and read the reasons.

## Still open, lower priority

The four `non-ancestor-reference` findings in n8n's own AI-workflow-builder
reference fixtures (`rag-assistant.json`, `invoice-pipeline.json`) are still
unfixed here. The shape is now confirmed real enough to be encoded as a test in
PreFlight (`test_separate_trigger_paths_cannot_see_each_other`), but nobody has
observed the runtime failure in those specific files.

## Decided, not open

Where the analyzer lives. It stays in both places: the TypeScript package is
n8n-side and could go upstream; the Python port is PreFlight's, deliberately
clean-room and re-licensed. See `DECISIONS.md`.
