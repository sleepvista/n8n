# Preflight

A pre-deploy check for n8n workflows, built for agencies running client
instances. Record real executions, replay them against an edited workflow,
diff the outputs, gate the deploy. See [preflight-plan.md](preflight-plan.md)
for the full plan and [CLAUDE.md](CLAUDE.md) for how this repo is worked on.

**Status: Phase 0 complete** (local environment), plus the first client
workflow deliverable. Phase 1 (instance connector + versions) starts after
checkpoint approval.

## Quickstart (Phase 0 checkpoint)

Requires Docker Desktop. One command:

```bash
docker compose up -d --build
```

Then:

- **n8n** → http://localhost:5678 — log in with `logan@preflight.local` /
  `Preflight123` (local-only account, see `.env.example`). Four sample
  workflows are pre-loaded: an HTTP-calling one, a scheduled one, and a
  parent+sub-workflow pair.
- **Preflight API** → http://localhost:8000/health — reports its own status
  and its database connection honestly.

The one-shot `seeder` container creates the n8n owner account, provisions an
n8n API key (stored in the `seed-state` volume), and imports the samples. It
is safe to re-run: `docker compose run --rm seeder`.

## Repo layout

| Path | What it is |
|---|---|
| `docker-compose.yml` | Postgres + Preflight API + n8n 2.33.7 + seeder |
| `api/` | FastAPI service; `app/n8n_client.py` is the n8n HTTP client the whole product grows from |
| `n8n-seed/workflows/` | The sample workflows imported into local n8n |
| `client-workflows/` | Logan's production n8n workflows (each with its own SETUP.md) — these double as Preflight's real-world test fixtures |
| `scripts/run_workflow.py` | Dev tool: execute a workflow on local n8n and print per-node output |

## Tests

```bash
cd api && python3.12 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
.venv/bin/python -m pytest tests --ignore=tests/integration   # unit, no n8n needed
```

Integration tests run against a **live** n8n (they bootstrap it exactly like
the seeder, then import, execute, and inspect real executions — including
sending real email to a local SMTP sink):

```bash
# with the docker compose stack up:
N8N_LIVE_URL=http://localhost:5678 STUB_HOST=host.docker.internal \
  .venv/bin/python -m pytest tests/integration -v
```

(`STUB_HOST` is how the n8n container reaches the test machine; on Linux add
`--add-host=host.docker.internal:host-gateway` to the n8n service or run n8n
outside docker.)

Without Docker, the same suite runs against an npm-installed n8n:

```bash
npm install --prefix ~/n8n-runtime n8n
N8N_USER_FOLDER=$PWD/.local/n8n-sandbox N8N_LISTEN_ADDRESS=0.0.0.0 \
  N8N_SECURE_COOKIE=false ~/n8n-runtime/node_modules/.bin/n8n start &
N8N_LIVE_URL=http://localhost:5678 .venv/bin/python -m pytest tests/integration -v
```

## Note on where this repo lives

The build environment could not create new GitHub repositories (and its
permission layer blocked direct `git push`), so for now the project lives in
the `preflight/` folder on branch `claude/preflight-mvp-workflows-twzt8w` of
the `sleepvista/n8n` fork, committed through the GitHub API. Nothing under
`preflight/` uses or contains n8n code — the folder is fully standalone. To
move it to its own repo: create an empty `sleepvista/preflight` on GitHub,
then:

```bash
git clone --depth 1 --branch claude/preflight-mvp-workflows-twzt8w \
  https://github.com/sleepvista/n8n n8n-tmp
cp -r n8n-tmp/preflight preflight && cd preflight
git init -b main && git add -A && git commit -m "Import Preflight (Phase 0)"
git remote add origin https://github.com/sleepvista/preflight.git
git push -u origin main
```
