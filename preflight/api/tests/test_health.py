from fastapi.testclient import TestClient

from app import main
from app.main import app


def test_health_reports_degraded_when_db_not_configured(monkeypatch):
    monkeypatch.setattr(main.settings, "database_url", "")
    with TestClient(app) as client:
        body = client.get("/health").json()
    assert body["status"] == "degraded"
    assert "not configured" in body["database"]


def test_health_reports_ok_when_db_reachable(monkeypatch):
    monkeypatch.setattr(main, "_check_database", lambda: "ok")
    with TestClient(app) as client:
        body = client.get("/health").json()
    assert body == {
        "service": "preflight-api",
        "version": app.version,
        "status": "ok",
        "database": "ok",
    }


def test_health_reports_degraded_when_db_unreachable(monkeypatch):
    monkeypatch.setattr(
        main.settings, "database_url", "postgresql://nobody:nothing@127.0.0.1:1/nope"
    )
    with TestClient(app) as client:
        body = client.get("/health").json()
    assert body["status"] == "degraded"
    assert body["database"].startswith("unreachable")
