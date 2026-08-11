"""Manually execute a workflow on a local n8n instance and print its result.

Development tool for verifying that seeded/imported workflows actually run —
the same "execute and capture per-node output" motion the Phase 3 replay
sandbox will need. Uses the owner login for the run call (the public API has
no manual-execute endpoint) and the public API to read the execution back.

Usage:
    python scripts/run_workflow.py "Sample: Scheduled Report" [--url http://localhost:5678]

Requires the same env vars as the seeder (N8N_OWNER_EMAIL / N8N_OWNER_PASSWORD)
or their .env.example defaults.
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "api"))

from app.config import settings  # noqa: E402
from app.n8n_client import N8nClient, N8nError  # noqa: E402

TRIGGER_TYPES = (
    "n8n-nodes-base.manualTrigger",
    "n8n-nodes-base.scheduleTrigger",
    "n8n-nodes-base.errorTrigger",
)


def print_execution(execution: dict) -> None:
    print(f"Status: {execution['status']}")
    run_data = execution.get("data", {}).get("resultData", {}).get("runData", {})
    for node_name, runs in run_data.items():
        for node_run in runs:
            branches = (node_run.get("data") or {}).get("main") or [[]]
            first_branch = branches[0] or []
            print(f"  node {node_name!r}: {len(first_branch)} item(s)")
            for item in first_branch[:3]:
                print(f"    {json.dumps(item.get('json', {}))[:200]}")
    error = execution.get("data", {}).get("resultData", {}).get("error")
    if error:
        print(f"  ERROR: {error.get('message')}")


def run(url: str, workflow_name: str, state_dir: Path) -> int:
    client = N8nClient(base_url=url)
    key_file = state_dir / "n8n-api-key"
    if not key_file.exists():
        print(f"No API key at {key_file} — run the seeder first.")
        return 1
    client.api_key = key_file.read_text().strip()

    workflows = {w["name"]: w for w in client.list_workflows()}
    if workflow_name not in workflows:
        print(f"Workflow {workflow_name!r} not found. Available: {sorted(workflows)}")
        return 1
    workflow_id = workflows[workflow_name]["id"]

    detail = client.get_workflow(workflow_id)
    trigger = next((n for n in detail["nodes"] if n["type"] in TRIGGER_TYPES), None)
    if trigger is None:
        print("Workflow has no manually-startable trigger node.")
        return 1

    client.login(settings.n8n_owner_email, settings.n8n_owner_password)
    execution_id = client.run_workflow_manually(workflow_id, trigger["name"])
    print(f"Started execution {execution_id} from trigger {trigger['name']!r}")

    execution = client.wait_for_execution(execution_id)
    print_execution(execution)
    return 0 if execution["status"] == "success" else 1


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("workflow_name")
    parser.add_argument("--url", default="http://localhost:5678")
    parser.add_argument("--state-dir", default=".local/seed-state")
    args = parser.parse_args()
    try:
        sys.exit(run(args.url, args.workflow_name, Path(args.state_dir)))
    except N8nError as exc:
        print(f"FAILED: {exc}")
        sys.exit(1)
