"""Preflight API service.

Phase 0 scope: prove the service boots, reaches its database, and reports
its own health honestly. The instance connector arrives in Phase 1.
"""

import asyncio

from fastapi import FastAPI

from .config import settings

app = FastAPI(title="Preflight API", version="0.0.1")


def _check_database() -> str:
    """Return 'ok' or a plain-language error. Never raises."""
    if not settings.database_url:
        return "not configured (DATABASE_URL is empty)"
    try:
        # Imported here so the API can still boot and report a useful health
        # message even if the driver is broken in a given environment.
        import psycopg

        with psycopg.connect(settings.database_url, connect_timeout=3) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT 1")
        return "ok"
    except Exception as exc:  # noqa: BLE001 — health must report, not crash
        return f"unreachable ({exc.__class__.__name__}: {exc})"


@app.get("/health")
async def health() -> dict:
    db_status = await asyncio.to_thread(_check_database)
    return {
        "service": "preflight-api",
        "version": app.version,
        "status": "ok" if db_status == "ok" else "degraded",
        "database": db_status,
    }
