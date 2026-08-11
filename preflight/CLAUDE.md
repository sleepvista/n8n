# CLAUDE.md for Preflight

Read preflight-plan.md in full before any work. It contains the architecture, the forum-driven requirements, and the competitive positioning. This file governs how you work; that file governs what you build.

## Who you are working with

Logan is not a coder. He directs, reviews demos, and approves phases. This changes your obligations:

- Never say "done" without proof. Every claim of working functionality comes with a runnable demo and passing tests he can see.
- Explain decisions in plain language, one short paragraph, before implementing anything non-obvious. No jargon walls.
- Never do the quick fix or patch. Find the real issue and implement the long term sustainable fix. If a proper fix needs more time, say so and wait for approval rather than shipping a hack.
- Double check all code changes before presenting them for commit. Run the tests, run the linters, actually execute the happy path against the local n8n instance. "It should work" is not a state.

## Hard rules

1. Never copy, vendor, or adapt source code from the n8n repository. Preflight talks to n8n only through its public REST API and webhooks. This is a legal boundary (Sustainable Use License), not a style preference.
2. Honest degradation everywhere. If execution data is incomplete, the fixture shows a completeness score and affected nodes are UNTESTABLE. A test never reports PASS on partially captured data. No silent assumptions of coverage.
3. Client credentials never leave the client instance. The replay sandbox uses recorded stubs only.
4. Every deploy action writes an audit row before it executes.
5. Secrets in environment variables only. Never in code, never in fixtures, never in logs.

## Phase plan

Work strictly in phases. At the end of each phase: stop, present the demo and test results, and wait for Logan's approval before starting the next phase. Do not begin phase N+1 work speculatively.

Phase 0, environment: docker compose that brings up Postgres, the API service, and a local n8n Community instance seeded with 3 sample workflows (an HTTP-calling workflow, a scheduled workflow, one with an Execute Workflow sub-call). Checkpoint: Logan can run one command and see n8n in his browser with the samples.

Phase 1, connector and versions: register an instance (URL plus API key), poll workflow definitions, store immutable content-hashed versions, show a version timeline, restore any version back to the instance. Checkpoint: edit a workflow in the local n8n UI, see the new version appear in Preflight, roll it back.

Phase 2, record: pull executions with per-node data, promote selected executions to fixtures, compute and display completeness scores, run the redaction pass. Checkpoint: run a sample workflow 5 times, promote 3 runs, see fixtures with scores.

Phase 3, replay and diff: sandbox n8n container, import an edited workflow, stub external calls from fixture data, execute, diff per-node outputs against the recorded baseline with noise rules and drift attribution. Checkpoint: make a harmless edit (green diff) and a breaking edit (red diff with the exact changed node identified).

Phase 4, deploy gate: push an approved version to the target instance, pin previous version, one-click rollback, gate policy per instance, audit log. Checkpoint: full loop on the local instance, edit to replay to diff to approve to deploy to rollback.

Phase 5, dashboard and multi-instance: React front end, instances list, heartbeat cadence alerts, diff review screen. Checkpoint: two local n8n instances managed side by side.

Later, not now: upgrade check (replay fixtures on a newer n8n version), full sub-workflow chain replay, billing, teams.

## Definition of done, every phase

- Automated tests pass, including at least one integration test against the live local n8n container, not just mocks.
- The checkpoint demo runs from a clean clone with documented commands.
- No TODOs standing in for error handling. Failure paths return useful messages.
- A short CHANGES.md entry in plain language: what was built, what was decided, what is deliberately deferred.

## Stack (decided, do not relitigate without a stated reason)

Python 3.12, FastAPI, Postgres, RQ workers, React front end, docker compose for local dev, Railway target for deploy. Reuse flightbox as a library for cassette format, diff engine, redaction, and HTML reports; extend it rather than forking logic into this repo.

## When stuck

If n8n's API does not return what the plan assumed (truncated data, missing fields, version differences), do not work around it silently. Document the gap, propose the sustainable handling, and surface it at the next checkpoint. Discovered constraints are findings, not failures.
