"""Application settings, read from environment variables prefixed with ``TBP_``."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

MIN_POLL_INTERVAL_S = 15


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="TBP_", env_file=".env", extra="ignore")

    base_url: str = "https://tcgbusfs.blob.core.windows.net/blobbus/"
    data_dir: Path = Path("data")
    poll_interval_s: int = 20
    flush_interval_s: int = 300
    max_buffer_records: int = 200_000
    http_timeout_s: float = 20
    user_agent: str = "taipei-bus-pulse/0.1 (+https://github.com/kio0420/kioo)"
    retention_days: int = 90
    health_log_interval_s: int = 300

    # API
    api_live_poll: bool = True
    api_cors_origins: list[str] = ["*"]
    web_dir: Path | None = None

    @field_validator("poll_interval_s")
    @classmethod
    def _poll_not_too_fast(cls, v: int) -> int:
        if v < MIN_POLL_INTERVAL_S:
            raise ValueError(f"poll_interval_s must be >= {MIN_POLL_INTERVAL_S} seconds (got {v})")
        return v

    @field_validator("base_url")
    @classmethod
    def _trailing_slash(cls, v: str) -> str:
        return v if v.endswith("/") else v + "/"

    @property
    def lake_dir(self) -> Path:
        return self.data_dir / "lake"

    @property
    def db_path(self) -> Path:
        return self.data_dir / "tbp.duckdb"

    @property
    def quarantine_dir(self) -> Path:
        return self.data_dir / "quarantine"


@lru_cache
def get_settings() -> Settings:
    return Settings()
