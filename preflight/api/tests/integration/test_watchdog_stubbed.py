"""End-to-end test of the SleepVista fulfillment watchdog on LIVE n8n.

The real workflow calls Etsy and Printful and sends email. Here those
externals are swapped for local stand-ins — exactly the replay technique
Preflight itself is built around:

- a stub HTTP server plays Etsy + Printful, serving fixture orders
- a local SMTP sink receives the alert email n8n actually sends
- the workflow JSON is imported with URLs/credentials rewritten to point at
  the stand-ins; every node, expression, and connection is the real thing

Requires N8N_LIVE_URL (see test_n8n_live.py) and that the n8n instance can
reach this test process (true when both run on the same host; from inside
docker, set STUB_HOST=host.docker.internal).
"""

import copy
import email
import json
import os
import socket
import tempfile
import threading
import time
from pathlib import Path

import pytest

from app import seed
from app.n8n_client import N8nClient

LIVE_URL = os.environ.get("N8N_LIVE_URL")
STUB_HOST = os.environ.get("STUB_HOST", "localhost")
STUB_PORT = 8001
SMTP_PORT = 1025

pytestmark = pytest.mark.skipif(
    not LIVE_URL, reason="N8N_LIVE_URL not set — no live n8n instance to test against"
)

WATCHDOG_DIR = (
    Path(__file__).resolve().parents[3]
    / "client-workflows"
    / "01-sleepvista-fulfillment-watchdog"
)

NOW = int(time.time())
HOURS = 3600


def etsy_receipt(
    receipt_id: int, age_hours: float, *, digital=False, shipped=False
) -> dict:
    return {
        "receipt_id": receipt_id,
        "name": f"Buyer {receipt_id}",
        "status": "paid",
        "is_paid": True,
        "is_shipped": shipped,
        "created_timestamp": NOW - int(age_hours * HOURS),
        "transactions": [
            {
                "transaction_id": receipt_id * 10,
                "title": "Dreamscape Print 18x24"
                if not digital
                else "Digital Wall Art Download",
                "quantity": 1,
                "is_digital": digital,
                "sku": f"SKU-{receipt_id}",
            }
        ],
    }


def printful_order(order_id: int, external_id: str, status: str) -> dict:
    return {
        "id": order_id,
        "external_id": external_id,
        "status": status,
        "created": NOW - 24 * HOURS,
    }


# Fixture scenario — one of each failure class plus healthy/skipped cases:
#   1001 fulfilled           -> healthy
#   1002 inprocess, 72h old  -> unshipped past grace (48h)
#   1003 no PF order, 5h old -> missing in Printful (grace 2h)
#   1004 PF failed           -> flagged
#   1005 PF onhold           -> flagged
#   1006 digital-only        -> skipped entirely
#   1007 no PF order, 1h old -> within missing-grace, no flag
#   1008 inprocess, 20h old  -> in progress, within grace, no flag
ETSY_RECEIPTS = [
    etsy_receipt(1001, 96, shipped=True),
    etsy_receipt(1002, 72),
    etsy_receipt(1003, 5),
    etsy_receipt(1004, 24),
    etsy_receipt(1005, 24),
    etsy_receipt(1006, 24, digital=True),
    etsy_receipt(1007, 1),
    etsy_receipt(1008, 20),
]

PRINTFUL_ORDERS = [
    printful_order(1, "1001", "fulfilled"),
    printful_order(2, "1002", "inprocess"),
    printful_order(4, "1004", "failed"),
    printful_order(5, "1005", "onhold"),
    printful_order(8, "1008", "inprocess"),
    printful_order(99, "unrelated-9999", "fulfilled"),
]

EXPECTED_ISSUES = {
    "unshipped past grace period",
    "missing in Printful",
    "Printful order failed",
    "Printful order onhold",
}


# --- stand-ins for the outside world -------------------------------------


class Stubs:
    """Stub Etsy/Printful HTTP APIs + an SMTP sink, run in threads."""

    def __init__(self):
        self.requests: list[dict] = []
        self.emails: list[email.message.Message] = []
        self._servers = []
        self._threads = []

    def start(self):
        from fastapi import FastAPI, Request
        import uvicorn

        api = FastAPI()

        @api.get("/v3/application/shops/{shop_id}/receipts")
        def receipts(shop_id: str, request: Request):
            self.requests.append(
                {
                    "api": "etsy",
                    "shop_id": shop_id,
                    "headers": dict(request.headers),
                    "query": dict(request.query_params),
                }
            )
            return {"count": len(ETSY_RECEIPTS), "results": ETSY_RECEIPTS}

        @api.get("/orders")
        def orders(request: Request):
            self.requests.append({"api": "printful", "headers": dict(request.headers)})
            return {
                "code": 200,
                "result": PRINTFUL_ORDERS,
                "paging": {"total": len(PRINTFUL_ORDERS), "offset": 0, "limit": 100},
            }

        server = uvicorn.Server(
            uvicorn.Config(api, host="0.0.0.0", port=STUB_PORT, log_level="warning")
        )
        thread = threading.Thread(target=server.run, daemon=True)
        thread.start()
        self._servers.append(server)
        self._threads.append(thread)

        from aiosmtpd.controller import Controller

        stubs = self

        class Sink:
            async def handle_DATA(self, server, session, envelope):
                stubs.emails.append(email.message_from_bytes(envelope.content))
                return "250 Message accepted"

        controller = Controller(Sink(), hostname="0.0.0.0", port=SMTP_PORT)
        controller.start()
        self._servers.append(controller)

        deadline = time.monotonic() + 15
        while time.monotonic() < deadline:
            try:
                socket.create_connection(("localhost", STUB_PORT), timeout=1).close()
                return
            except OSError:
                time.sleep(0.3)
        raise RuntimeError("stub HTTP server did not come up")

    def stop(self):
        for server in self._servers:
            if hasattr(server, "should_exit"):
                server.should_exit = True
            else:
                server.stop()


# --- rewiring the workflow to the stand-ins ------------------------------


def rewire_for_stubs(workflow: dict, smtp_credential: dict) -> dict:
    """Point external calls at the stubs; attach the sink SMTP credential."""
    wf = copy.deepcopy(workflow)
    wf["name"] = f"TEST {wf['name']} (Stubbed)"
    for node in wf["nodes"]:
        params = node.get("parameters", {})
        if node["type"] == "n8n-nodes-base.httpRequest":
            params.pop("authentication", None)
            params.pop("genericAuthType", None)
            node.pop("credentials", None)
            base = f"http://{STUB_HOST}:{STUB_PORT}"
            if "etsy" in node["name"].lower():
                params["url"] = (
                    f"={base}/v3/application/shops/{{{{ $json.etsy_shop_id }}}}/receipts"
                )
            else:
                params["url"] = f"{base}/orders"
        if node["type"] == "n8n-nodes-base.emailSend":
            node["credentials"] = {
                "smtp": {"id": smtp_credential["id"], "name": smtp_credential["name"]}
            }
    return wf


@pytest.fixture(scope="module")
def stubs():
    s = Stubs()
    s.start()
    yield s
    s.stop()


@pytest.fixture(scope="module")
def client() -> N8nClient:
    c = N8nClient(base_url=LIVE_URL)
    seed.wait_until_ready(c)
    state_dir = Path(
        os.environ.get("SEED_STATE_DIR", tempfile.mkdtemp(prefix="preflight-seed-"))
    )
    seed.obtain_api_key(c, state_dir)
    c.login(seed.settings.n8n_owner_email, seed.settings.n8n_owner_password)
    return c


@pytest.fixture(scope="module")
def smtp_credential(client: N8nClient) -> dict:
    return client.create_credential(
        name=f"TEST SMTP sink {NOW}",
        credential_type="smtp",
        data={
            "user": "",
            "password": "",
            "host": STUB_HOST,
            "port": SMTP_PORT,
            "secure": False,
            "disableStartTls": True,
        },
    )


def run_to_completion(client: N8nClient, workflow_id: str, trigger: str) -> dict:
    execution_id = client.run_workflow_manually(workflow_id, trigger)
    return client.wait_for_execution(execution_id)


def node_output(execution: dict, node_name: str) -> list[dict]:
    runs = execution["data"]["resultData"]["runData"].get(node_name)
    assert runs, (
        f"node {node_name!r} did not run. Ran: {list(execution['data']['resultData']['runData'])}"
    )
    return [item["json"] for item in (runs[0]["data"]["main"][0] or [])]


def test_watchdog_flags_all_failure_classes_and_emails_once(
    client, stubs, smtp_credential
):
    source = json.loads(
        (WATCHDOG_DIR / "sleepvista-fulfillment-watchdog.json").read_text()
    )
    imported = client.upsert_workflow_by_name(rewire_for_stubs(source, smtp_credential))

    execution = run_to_completion(client, imported["id"], "Every Morning at 8")
    assert execution["status"] == "success", (
        execution.get("data", {}).get("resultData", {}).get("error")
    )

    analysis = node_output(execution, "Analyze Fulfillment")[0]
    assert analysis["healthy"] is False
    assert analysis["flag_count"] == 4
    assert {f["issue"] for f in analysis["flags"]} == EXPECTED_ISSUES
    assert analysis["skipped_digital_orders"] == 1
    assert analysis["checked_physical_orders"] == 7

    # Both APIs were called with the headers the real services require.
    etsy_calls = [r for r in stubs.requests if r["api"] == "etsy"]
    printful_calls = [r for r in stubs.requests if r["api"] == "printful"]
    assert etsy_calls and etsy_calls[-1]["headers"].get("x-api-key")
    assert etsy_calls[-1]["query"]["was_paid"] == "true"
    assert printful_calls and printful_calls[-1]["headers"].get("x-pf-store-id")

    # Exactly one alert email arrived at the SMTP sink, listing every flag.
    assert len(stubs.emails) == 1
    message = stubs.emails[0]
    assert "4 order(s) need attention" in message["Subject"]
    body = message.get_payload(decode=True).decode(errors="replace")
    for receipt_id in ("1002", "1003", "1004", "1005"):
        assert receipt_id in body
    assert "1001" not in body  # healthy order must not be flagged
    assert "Skipped 1 digital-only order(s)" in body


def test_watchdog_stays_silent_when_healthy(client, stubs, smtp_credential):
    """With every order fulfilled, the email branch must not fire."""
    healthy_receipts = [etsy_receipt(1001, 96, shipped=True)]
    healthy_orders = [printful_order(1, "1001", "fulfilled")]
    emails_before = len(stubs.emails)

    global ETSY_RECEIPTS, PRINTFUL_ORDERS
    original = (ETSY_RECEIPTS, PRINTFUL_ORDERS)
    ETSY_RECEIPTS, PRINTFUL_ORDERS = healthy_receipts, healthy_orders
    try:
        source = json.loads(
            (WATCHDOG_DIR / "sleepvista-fulfillment-watchdog.json").read_text()
        )
        imported = client.upsert_workflow_by_name(
            rewire_for_stubs(source, smtp_credential)
        )
        execution = run_to_completion(client, imported["id"], "Every Morning at 8")
    finally:
        ETSY_RECEIPTS, PRINTFUL_ORDERS = original

    assert execution["status"] == "success"
    analysis = node_output(execution, "Analyze Fulfillment")[0]
    assert analysis["healthy"] is True and analysis["flag_count"] == 0
    run_data = execution["data"]["resultData"]["runData"]
    assert "All Healthy - Stay Silent" in run_data
    assert "Send Alert Email" not in run_data
    assert len(stubs.emails) == emails_before  # silence means healthy


def test_failure_alert_workflow_sends_email_on_error(client, stubs, smtp_credential):
    source = json.loads((WATCHDOG_DIR / "watchdog-failure-alert.json").read_text())
    rewired = copy.deepcopy(source)
    rewired["name"] = f"TEST {rewired['name']} (Stubbed)"
    for node in rewired["nodes"]:
        if node["type"] == "n8n-nodes-base.emailSend":
            node["credentials"] = {
                "smtp": {"id": smtp_credential["id"], "name": smtp_credential["name"]}
            }
    imported = client.upsert_workflow_by_name(rewired)

    emails_before = len(stubs.emails)
    # Manual runs of an Error Trigger feed it mock error data — good enough to
    # prove the failure email goes out with workflow/error details filled in.
    execution = run_to_completion(client, imported["id"], "On Workflow Error")
    assert execution["status"] == "success"
    assert len(stubs.emails) == emails_before + 1
    message = stubs.emails[-1]
    assert "WATCHDOG FAILED" in message["Subject"]
    body = message.get_payload(decode=True).decode(errors="replace")
    assert "DID NOT run" in body
