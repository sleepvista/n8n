"""HTTP client for a single n8n instance.

Talks ONLY to n8n's HTTP surface — the public REST API (/api/v1) for real
work, plus two documented UI endpoints (/rest/owner/setup, /rest/login,
/rest/api-keys) that exist solely so local-dev bootstrap needs zero clicks.
Preflight never touches n8n source code or its database directly.

This module is the Phase 0 seed of the Phase 1 instance connector.
"""

from dataclasses import dataclass, field

import httpx


class N8nError(Exception):
    """A call to n8n failed. The message says which call and why."""


# Scopes requested for the provisioned API key: exactly what Preflight's
# roadmap needs (workflows + executions), nothing more.
API_KEY_SCOPES = [
    "workflow:create",
    "workflow:read",
    "workflow:update",
    "workflow:list",
    "workflow:activate",
    "workflow:deactivate",
    "execution:read",
    "execution:list",
    # Local-dev tests provision throwaway credentials (e.g. an SMTP sink).
    "credential:create",
]

# The public API rejects unknown top-level keys, so imports must send only
# these fields from an exported workflow JSON.
IMPORTABLE_WORKFLOW_FIELDS = ("name", "nodes", "connections", "settings")


@dataclass
class N8nClient:
    base_url: str
    api_key: str | None = None
    timeout: float = 30.0
    transport: httpx.BaseTransport | None = None
    _cookies: httpx.Cookies = field(default_factory=httpx.Cookies)

    def _client(self) -> httpx.Client:
        kwargs: dict = {
            "base_url": self.base_url.rstrip("/"),
            "timeout": self.timeout,
            "cookies": self._cookies,
        }
        if self.transport is not None:
            kwargs["transport"] = self.transport
        return httpx.Client(**kwargs)

    # -- availability -------------------------------------------------------

    def is_ready(self) -> bool:
        """True when n8n answers its readiness probe."""
        try:
            with self._client() as c:
                return c.get("/healthz/readiness").status_code == 200
        except httpx.HTTPError:
            return False

    # -- local-dev bootstrap (cookie-authenticated UI endpoints) ------------

    def setup_owner(
        self, email: str, password: str, first_name: str, last_name: str
    ) -> bool:
        """Claim the instance's owner account.

        Returns True if the owner was created now, False if the instance
        already had one (not an error — the seeder is re-runnable).
        """
        with self._client() as c:
            resp = c.post(
                "/rest/owner/setup",
                json={
                    "email": email,
                    "password": password,
                    "firstName": first_name,
                    "lastName": last_name,
                },
            )
            if resp.status_code == 200:
                self._cookies.update(resp.cookies)
                return True
            if resp.status_code == 400:
                # Owner exists already; the caller should log in instead.
                return False
            raise N8nError(
                f"owner setup failed: HTTP {resp.status_code}: {resp.text[:300]}"
            )

    def login(self, email: str, password: str) -> None:
        with self._client() as c:
            resp = c.post(
                "/rest/login",
                json={"emailOrLdapLoginId": email, "password": password},
            )
            if resp.status_code != 200:
                raise N8nError(
                    f"login failed: HTTP {resp.status_code}: {resp.text[:300]}"
                )
            self._cookies.update(resp.cookies)

    def create_api_key(self, label: str) -> str:
        """Create a public-API key for the logged-in user; returns the raw key."""
        with self._client() as c:
            resp = c.post(
                "/rest/api-keys",
                json={"label": label, "scopes": API_KEY_SCOPES, "expiresAt": None},
            )
            if resp.status_code != 200:
                raise N8nError(
                    f"API key creation failed: HTTP {resp.status_code}: {resp.text[:300]}"
                )
            raw = resp.json().get("data", resp.json()).get("rawApiKey")
            if not raw:
                raise N8nError("API key creation returned no rawApiKey")
            return raw

    # -- public API (/api/v1) ----------------------------------------------

    def _api_headers(self) -> dict:
        if not self.api_key:
            raise N8nError("no API key set — bootstrap the instance first")
        return {"X-N8N-API-KEY": self.api_key}

    def api_key_works(self) -> bool:
        try:
            with self._client() as c:
                resp = c.get(
                    "/api/v1/workflows",
                    params={"limit": 1},
                    headers=self._api_headers(),
                )
                return resp.status_code == 200
        except (httpx.HTTPError, N8nError):
            return False

    def list_workflows(self) -> list[dict]:
        """All workflows, following cursor pagination to the end."""
        workflows: list[dict] = []
        cursor: str | None = None
        with self._client() as c:
            while True:
                params: dict = {"limit": 100}
                if cursor:
                    params["cursor"] = cursor
                resp = c.get(
                    "/api/v1/workflows", params=params, headers=self._api_headers()
                )
                if resp.status_code != 200:
                    raise N8nError(
                        f"listing workflows failed: HTTP {resp.status_code}: {resp.text[:300]}"
                    )
                body = resp.json()
                workflows.extend(body.get("data", []))
                cursor = body.get("nextCursor")
                if not cursor:
                    return workflows

    def update_workflow(self, workflow_id: str, workflow: dict) -> dict:
        payload = {k: workflow[k] for k in IMPORTABLE_WORKFLOW_FIELDS if k in workflow}
        payload.setdefault("settings", {})
        with self._client() as c:
            resp = c.put(
                f"/api/v1/workflows/{workflow_id}",
                json=payload,
                headers=self._api_headers(),
            )
            if resp.status_code != 200:
                raise N8nError(
                    f"updating workflow {workflow_id} failed: HTTP {resp.status_code}: {resp.text[:300]}"
                )
            return resp.json()

    def upsert_workflow_by_name(self, workflow: dict) -> dict:
        """Create the workflow, or replace the existing one with the same name."""
        existing = [
            w for w in self.list_workflows() if w["name"] == workflow.get("name")
        ]
        if existing:
            return self.update_workflow(existing[0]["id"], workflow)
        return self.create_workflow(workflow)

    def create_credential(self, name: str, credential_type: str, data: dict) -> dict:
        """Create a credential via the public API (used by local-dev tests)."""
        with self._client() as c:
            resp = c.post(
                "/api/v1/credentials",
                json={"name": name, "type": credential_type, "data": data},
                headers=self._api_headers(),
            )
            if resp.status_code != 200:
                raise N8nError(
                    f"creating credential {name!r} failed: HTTP {resp.status_code}: {resp.text[:300]}"
                )
            return resp.json()

    def get_workflow(self, workflow_id: str) -> dict:
        with self._client() as c:
            resp = c.get(
                f"/api/v1/workflows/{workflow_id}", headers=self._api_headers()
            )
            if resp.status_code != 200:
                raise N8nError(
                    f"fetching workflow {workflow_id} failed: HTTP {resp.status_code}"
                )
            return resp.json()

    def get_execution(self, execution_id: str, include_data: bool = False) -> dict:
        with self._client() as c:
            resp = c.get(
                f"/api/v1/executions/{execution_id}",
                params={"includeData": "true"} if include_data else None,
                headers=self._api_headers(),
            )
            if resp.status_code != 200:
                raise N8nError(
                    f"fetching execution {execution_id} failed: HTTP {resp.status_code}"
                )
            return resp.json()

    # -- manual execution (cookie-authenticated; local-dev/testing only) ----

    def run_workflow_manually(
        self, workflow_id: str, trigger_name: str, destination_node: str | None = None
    ) -> str:
        """Start a manual run; returns the execution id.

        Requires a prior login(). ``destination_node`` (inclusive) limits how
        far the run goes — useful for exercising logic without side-effect
        nodes like email senders.
        """
        payload: dict = {"triggerToStartFrom": {"name": trigger_name}}
        if destination_node:
            payload["destinationNode"] = {
                "nodeName": destination_node,
                "mode": "inclusive",
            }
        with self._client() as c:
            resp = c.post(f"/rest/workflows/{workflow_id}/run", json=payload)
            if resp.status_code != 200:
                raise N8nError(
                    f"manual run failed: HTTP {resp.status_code}: {resp.text[:300]}"
                )
            body = resp.json().get("data", resp.json())
            execution_id = body.get("executionId")
            if not execution_id:
                raise N8nError(f"manual run returned no executionId: {resp.text[:300]}")
            return str(execution_id)

    def wait_for_execution(self, execution_id: str, timeout: float = 60.0) -> dict:
        """Poll until the execution finishes; returns it with full data."""
        import time as _time

        deadline = _time.monotonic() + timeout
        while _time.monotonic() < deadline:
            try:
                execution = self.get_execution(execution_id, include_data=True)
            except N8nError:
                execution = None
            if execution and (
                execution.get("finished")
                or execution.get("status") in ("success", "error", "crashed")
            ):
                return execution
            _time.sleep(1)
        raise N8nError(f"execution {execution_id} did not finish within {timeout}s")

    def create_workflow(self, workflow: dict) -> dict:
        """Import a workflow. Strips fields the public API rejects on create."""
        payload = {k: workflow[k] for k in IMPORTABLE_WORKFLOW_FIELDS if k in workflow}
        missing = [k for k in ("name", "nodes", "connections") if k not in payload]
        if missing:
            raise N8nError(f"workflow JSON is missing required fields: {missing}")
        payload.setdefault("settings", {})
        with self._client() as c:
            resp = c.post(
                "/api/v1/workflows", json=payload, headers=self._api_headers()
            )
            if resp.status_code != 200:
                raise N8nError(
                    f"creating workflow {payload['name']!r} failed: "
                    f"HTTP {resp.status_code}: {resp.text[:300]}"
                )
            return resp.json()
