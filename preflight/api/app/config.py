"""Configuration. Values come from environment variables only (hard rule #5)."""

from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    # Preflight's own database. Empty means "no database configured", which
    # /health reports honestly instead of pretending everything is fine.
    database_url: str = ""

    # Local-dev n8n instance the seeder targets. These defaults are the
    # documented local-dev values from .env.example, not secrets.
    n8n_url: str = "http://n8n:5678"
    n8n_owner_email: str = "logan@preflight.local"
    n8n_owner_password: str = "Preflight123"
    n8n_owner_first_name: str = "Logan"
    n8n_owner_last_name: str = "Local"

    seed_workflows_dir: str = "/seed/workflows"
    # Where the seeder persists the provisioned n8n API key between runs.
    seed_state_dir: str = "/seed-state"


settings = Settings()
