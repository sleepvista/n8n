"""Integration tests against a LIVE n8n instance — not mocks.

Point N8N_LIVE_URL at a running n8n (e.g. http://localhost:5678 from the
docker compose stack, or a locally started instance) and run:

    N8N_LIVE_URL=http://localhost:5678 pytest tests/integration -v

The test bootstraps the instance exactly like the seeder does (owner account,
API key, sample workflow import) and then verifies through the public API
that all four sample workflows exist. Skipped when N8N_LIVE_URL is unset so
the unit suite stays runnable anywhere.
"""

import os
import tempfile
from pathlib import Path

import pytest

from app import seed
from app.n8n_client import N8nClient

LIVE_URL = os.environ.get("N8N_LIVE_URL")

pytestmark = pytest.mark.skipif(
    not LIVE_URL, reason="N8N_LIVE_URL not set — no live n8n instance to test against"
)

EXPECTED_WORKFLOWS = {
    "Sample: HTTP Status Check",
    "Sample: Scheduled Report",
    "Sample: Parent With Sub-Workflow",
    "Sample: Sub-Workflow (Uppercase)",
}

SEED_DIR = Path(__file__).resolve().parents[3] / "n8n-seed" / "workflows"


@pytest.fixture(scope="module")
def seeded_client() -> N8nClient:
    client = N8nClient(base_url=LIVE_URL)
    seed.wait_until_ready(client)
    state_dir = Path(
        os.environ.get("SEED_STATE_DIR", tempfile.mkdtemp(prefix="preflight-seed-"))
    )
    seed.obtain_api_key(client, state_dir)
    seed.import_workflows(client, seed.load_seed_files(SEED_DIR))
    return client


def test_seeder_is_idempotent_and_all_samples_exist(seeded_client: N8nClient):
    # Second run must be a clean no-op, not a duplicate import.
    seed.import_workflows(seeded_client, seed.load_seed_files(SEED_DIR))

    names = [w["name"] for w in seeded_client.list_workflows()]
    assert EXPECTED_WORKFLOWS.issubset(set(names))
    for expected in EXPECTED_WORKFLOWS:
        assert names.count(expected) == 1, f"{expected!r} was imported more than once"


def test_parent_references_real_subworkflow_id(seeded_client: N8nClient):
    workflows = {w["name"]: w for w in seeded_client.list_workflows()}
    sub_id = workflows["Sample: Sub-Workflow (Uppercase)"]["id"]

    with seeded_client._client() as c:
        resp = c.get(
            f"/api/v1/workflows/{workflows['Sample: Parent With Sub-Workflow']['id']}",
            headers={"X-N8N-API-KEY": seeded_client.api_key},
        )
    assert resp.status_code == 200
    parent = resp.json()
    call_node = next(
        n for n in parent["nodes"] if n["type"] == "n8n-nodes-base.executeWorkflow"
    )
    assert call_node["parameters"]["workflowId"]["value"] == sub_id
    assert "__PREFLIGHT_WORKFLOW_ID__" not in str(call_node["parameters"])
