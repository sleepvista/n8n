import json

import httpx
import pytest

from app.n8n_client import N8nClient, N8nError


def make_client(handler) -> N8nClient:
    return N8nClient(
        base_url="http://n8n.test",
        api_key="test-key",
        transport=httpx.MockTransport(handler),
    )


def test_create_workflow_sends_only_importable_fields():
    captured = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["body"] = json.loads(request.content)
        captured["api_key"] = request.headers.get("X-N8N-API-KEY")
        return httpx.Response(200, json={"id": "wf1", "name": "Test"})

    client = make_client(handler)
    exported = {
        "name": "Test",
        "nodes": [],
        "connections": {},
        "settings": {"executionOrder": "v1"},
        # Fields an editor export carries but the public API rejects:
        "active": True,
        "pinData": {},
        "versionId": "abc",
        "meta": {"instanceId": "xyz"},
        "tags": [],
    }
    created = client.create_workflow(exported)

    assert created["id"] == "wf1"
    assert captured["api_key"] == "test-key"
    assert set(captured["body"].keys()) == {"name", "nodes", "connections", "settings"}


def test_create_workflow_rejects_incomplete_json():
    client = make_client(lambda request: httpx.Response(200, json={}))
    with pytest.raises(N8nError, match="missing required fields"):
        client.create_workflow({"name": "No nodes here"})


def test_create_workflow_surfaces_api_error_with_name_and_status():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            400, json={"message": "request/body must NOT have additional properties"}
        )

    client = make_client(handler)
    with pytest.raises(N8nError, match=r"'Broken'.*HTTP 400"):
        client.create_workflow({"name": "Broken", "nodes": [], "connections": {}})


def test_list_workflows_follows_pagination():
    pages = {
        None: {"data": [{"id": "1", "name": "A"}], "nextCursor": "c2"},
        "c2": {"data": [{"id": "2", "name": "B"}], "nextCursor": None},
    }

    def handler(request: httpx.Request) -> httpx.Response:
        cursor = httpx.URL(str(request.url)).params.get("cursor")
        return httpx.Response(200, json=pages[cursor])

    client = make_client(handler)
    workflows = client.list_workflows()
    assert [w["id"] for w in workflows] == ["1", "2"]


def test_api_calls_require_key():
    client = N8nClient(base_url="http://n8n.test")
    with pytest.raises(N8nError, match="no API key"):
        client.list_workflows()
