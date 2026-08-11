"""Seed the local n8n instance: owner account, API key, sample workflows.

Run as a one-shot container by docker compose (or directly:
``python -m app.seed``). Safe to re-run — every step checks what already
exists before acting.

Sub-workflow references: a workflow JSON may contain the placeholder
``__PREFLIGHT_WORKFLOW_ID__<file-stem>__`` (e.g. for an Execute Workflow
node). Workflow IDs only exist after import, so files without placeholders
are imported first and the placeholder is replaced with the real ID of the
workflow imported from ``<file-stem>.json``.
"""

import json
import re
import sys
import time
from pathlib import Path

from .config import settings
from .n8n_client import N8nClient, N8nError

PLACEHOLDER_RE = re.compile(r"__PREFLIGHT_WORKFLOW_ID__([A-Za-z0-9._-]+)__")
READY_TIMEOUT_SECONDS = 180


def log(message: str) -> None:
    print(f"[seed] {message}", flush=True)


def wait_until_ready(client: N8nClient) -> None:
    deadline = time.monotonic() + READY_TIMEOUT_SECONDS
    while time.monotonic() < deadline:
        if client.is_ready():
            return
        time.sleep(2)
    raise N8nError(
        f"n8n at {client.base_url} did not become ready within {READY_TIMEOUT_SECONDS}s"
    )


def obtain_api_key(client: N8nClient, state_dir: Path) -> str:
    """Reuse the stored API key if it still works, otherwise provision one."""
    key_file = state_dir / "n8n-api-key"
    if key_file.exists():
        client.api_key = key_file.read_text().strip()
        if client.api_key_works():
            log("reusing existing API key")
            return client.api_key
        log("stored API key no longer works — provisioning a new one")

    created = client.setup_owner(
        email=settings.n8n_owner_email,
        password=settings.n8n_owner_password,
        first_name=settings.n8n_owner_first_name,
        last_name=settings.n8n_owner_last_name,
    )
    if created:
        log(f"owner account created: {settings.n8n_owner_email}")
    else:
        log("owner account already exists — logging in")
        client.login(settings.n8n_owner_email, settings.n8n_owner_password)

    # Label must be unique per user in n8n, so a lost key file must not
    # collide with the previously provisioned key's label.
    client.api_key = client.create_api_key(label=f"preflight-seeder-{int(time.time())}")
    state_dir.mkdir(parents=True, exist_ok=True)
    key_file.write_text(client.api_key + "\n")
    key_file.chmod(0o600)
    log(f"API key provisioned and stored at {key_file}")
    return client.api_key


def load_seed_files(workflows_dir: Path) -> dict[str, dict]:
    """Map of file stem -> parsed workflow JSON, with helpful failure messages."""
    files = sorted(workflows_dir.glob("*.json"))
    if not files:
        raise N8nError(f"no workflow JSON files found in {workflows_dir}")
    seeds: dict[str, dict] = {}
    for path in files:
        try:
            seeds[path.stem] = json.loads(path.read_text())
        except json.JSONDecodeError as exc:
            raise N8nError(f"{path.name} is not valid JSON: {exc}") from exc
    return seeds


def import_workflows(client: N8nClient, seeds: dict[str, dict]) -> None:
    existing_names = {wf["name"] for wf in client.list_workflows()}
    imported_ids: dict[str, str] = {}

    # Two passes: dependency-free workflows first so their IDs are known when
    # placeholder-carrying workflows import in the second pass.
    def needs_ids(workflow: dict) -> set[str]:
        return set(PLACEHOLDER_RE.findall(json.dumps(workflow)))

    ordered = sorted(seeds.items(), key=lambda item: len(needs_ids(item[1])) > 0)

    for stem, workflow in ordered:
        name = workflow.get("name", stem)
        raw = json.dumps(workflow)
        for dep_stem in needs_ids(workflow):
            if dep_stem not in imported_ids:
                dep = seeds.get(dep_stem)
                if dep is None:
                    raise N8nError(
                        f"{stem}.json references {dep_stem}.json, which is not in the seed set"
                    )
                # Dependency exists in the seed set but was already present on
                # the instance in a previous run — look its ID up by name.
                match = [w for w in client.list_workflows() if w["name"] == dep["name"]]
                if not match:
                    raise N8nError(
                        f"cannot resolve ID for {dep_stem}.json — "
                        f"workflow {dep['name']!r} not found on the instance"
                    )
                imported_ids[dep_stem] = match[0]["id"]
            raw = raw.replace(
                f"__PREFLIGHT_WORKFLOW_ID__{dep_stem}__", imported_ids[dep_stem]
            )
        workflow = json.loads(raw)

        if name in existing_names:
            log(f"skipping {name!r} — already present")
            if stem not in imported_ids:
                match = [w for w in client.list_workflows() if w["name"] == name]
                if match:
                    imported_ids[stem] = match[0]["id"]
            continue

        created = client.create_workflow(workflow)
        imported_ids[stem] = created["id"]
        log(f"imported {name!r} (id {created['id']})")


def main() -> int:
    client = N8nClient(base_url=settings.n8n_url)
    log(f"waiting for n8n at {settings.n8n_url} ...")
    try:
        wait_until_ready(client)
        obtain_api_key(client, Path(settings.seed_state_dir))
        seeds = load_seed_files(Path(settings.seed_workflows_dir))
        import_workflows(client, seeds)
    except N8nError as exc:
        log(f"FAILED: {exc}")
        return 1
    log("done — open n8n and log in with the owner account from .env.example")
    return 0


if __name__ == "__main__":
    sys.exit(main())
