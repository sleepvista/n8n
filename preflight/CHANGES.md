# Changes

Plain-language log of what was built, what was decided, and what was
deliberately deferred. Newest first.

## 2026-08-11 — Phase 0 (environment) + Workflow 1 (fulfillment watchdog)

**What was built**

- One-command local environment (`docker compose up -d --build`): Postgres,
  the Preflight API service, a pinned n8n 2.33.7 Community instance, and a
  seeder that creates the n8n login, provisions an API key, and imports four
  sample workflows (HTTP-calling, scheduled, and a parent + sub-workflow
  pair). Re-running the seeder is always safe — it skips what exists.
- The beginnings of the real product inside `api/`: an n8n client that talks
  only to n8n's HTTP API (never its code or database), plus a `/health`
  endpoint that reports problems instead of hiding them.
- **SleepVista Fulfillment Watchdog** (first of the three client workflows):
  daily 8 AM Edmonton check that matches Etsy orders to Printful orders and
  emails only when something is wrong — unshipped past 48h, failed, on hold,
  or missing from Printful. Digital downloads excluded. A companion workflow
  emails if the watchdog itself breaks, so it can never fail silently.

**How it was proven**

- 8 unit tests + 5 integration tests, all passing. The integration tests run
  against a real n8n 2.33.7 instance: they bootstrap it, import workflows
  through the public API, execute them, and read back per-node results. The
  watchdog was executed end-to-end with realistic fake Etsy/Printful data and
  a real local mail server: all four failure types flagged correctly, exactly
  one email sent, silence when healthy, failure-alert email on crash.

**Decisions**

- n8n version pinned to 2.33.7 everywhere (compose + tests) — version skew is
  a known hard problem, so Preflight always states which n8n it was tested on.
- The build environment had no Docker, so the compose stack itself could not
  be booted here; every moving part inside it (seeder, API, workflows,
  n8n interaction) was tested against a real n8n installed via npm instead.
  The compose file is the same logic pointed at containers — but "compose up
  works on Logan's machine" is exactly what the Phase 0 checkpoint run
  verifies.
- Etsy/Printful developer docs were blocked from this network; API shapes
  were verified from Etsy's current official OpenAPI-generated SDK and
  Printful's published clients/help pages instead. The remaining live-account
  assumptions are listed in the watchdog's SETUP.md with a first-run
  checklist that confirms them.
- The GitHub integration cannot create repositories, so the project lives in
  a `preflight/` folder on a branch of the n8n fork for now (no n8n code is
  used by or mixed into the folder — the license boundary is kept).
  Migration path documented in README.

**Deliberately deferred**

- Phases 1–5 (connector/versions, record, replay/diff, deploy gate,
  dashboard) — awaiting Phase 0 checkpoint approval.
- Workflows 2 (tax appeal funnel) and 3 (morning digest) — blocked on three
  answers from Logan: analysis-engine endpoint, where to log sales
  (Google Sheet vs Supabase), and how to read Railway health.
- flightbox integration — nothing in Phase 0 needed the cassette/diff engine
  yet; it enters in Phase 2/3.
- Etsy/Printful pagination beyond 100 orders per run — noted in SETUP.md,
  not needed at current volume.
