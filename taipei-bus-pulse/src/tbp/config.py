"""Application settings, read from environment variables prefixed with ``TBP_``."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Annotated, Any

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

from tbp.feeds.models import ALL_CITIES, City, parse_city

MIN_POLL_INTERVAL_S = 15
FEED_HOST = "https://tcgbusfs.blob.core.windows.net/"


def default_city_url(city: City) -> str:
    return f"{FEED_HOST}{city.feed_path}/"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="TBP_", env_file=".env", extra="ignore")

    # Cities to collect / serve. Env: TBP_CITIES=TPE,NTPC
    cities: Annotated[list[City], NoDecode] = list(ALL_CITIES)
    # Base URL per city. Env (JSON): TBP_CITY_BASE_URLS='{"NTPC": "https://.../ntpcbus/"}'
    city_base_urls: dict[City, str] = {}
    # Backwards-compatible alias for the Taipei base URL (TBP_BASE_URL).
    base_url: str = default_city_url(City.TPE)

    data_dir: Path = Path("data")
    poll_interval_s: int = 20
    flush_interval_s: int = 300
    max_buffer_records: int = 200_000
    http_timeout_s: float = 20
    # Size limits for one feed download (the largest real files are ~1.5 MB compressed and
    # ~10.5 MB decoded): protect the collector and the API from oversized or gzip-bomb payloads.
    max_feed_bytes: int = 20_000_000
    max_feed_decoded_bytes: int = 100_000_000
    user_agent: str = "taipei-bus-pulse/0.2 (+https://github.com/kio0420/kioo)"
    retention_days: int = 90
    health_log_interval_s: int = 300

    # API
    api_live_poll: bool = True
    api_cors_origins: list[str] = ["*"]
    web_dir: Path | None = None

    @field_validator("cities", mode="before")
    @classmethod
    def _split_cities(cls, v: Any) -> Any:
        if isinstance(v, str):
            v = [x for x in v.replace(";", ",").split(",") if x.strip()]
        if isinstance(v, list | tuple):
            out: list[City] = []
            for x in v:
                c = parse_city(x)
                if c not in out:
                    out.append(c)
            return out
        return v

    @field_validator("cities")
    @classmethod
    def _at_least_one_city(cls, v: list[City]) -> list[City]:
        if not v:
            raise ValueError("cities must not be empty")
        return v

    @field_validator("poll_interval_s")
    @classmethod
    def _poll_not_too_fast(cls, v: int) -> int:
        if v < MIN_POLL_INTERVAL_S:
            raise ValueError(f"poll_interval_s must be >= {MIN_POLL_INTERVAL_S} seconds (got {v})")
        return v

    @field_validator("retention_days")
    @classmethod
    def _retention_positive(cls, v: int) -> int:
        # 0 or a negative value would make `compact --prune` delete everything (including
        # today's partitions); there is no "keep forever" value, use a large number instead.
        if v < 1:
            raise ValueError(f"retention_days must be >= 1 (got {v})")
        return v

    @field_validator("base_url")
    @classmethod
    def _trailing_slash(cls, v: str) -> str:
        return v if v.endswith("/") else v + "/"

    @model_validator(mode="after")
    def _resolve_city_urls(self) -> Settings:
        urls = {c: default_city_url(c) for c in City}
        # base_url stays the Taipei URL unless city_base_urls names TPE explicitly.
        urls[City.TPE] = self.base_url
        for city, url in self.city_base_urls.items():
            urls[city] = url if url.endswith("/") else url + "/"
        self.city_base_urls = urls
        self.base_url = urls[City.TPE]
        return self

    def url_for(self, city: City) -> str:
        return self.city_base_urls[city]

    @property
    def lake_dir(self) -> Path:
        return self.data_dir / "lake"

    @property
    def db_path(self) -> Path:
        return self.data_dir / "tbp.duckdb"

    @property
    def duckdb_temp_dir(self) -> Path:
        """Where DuckDB spills large sorts/joins (must be writable; see db.memory_connect)."""
        return self.data_dir / ".duckdb_tmp"

    @property
    def quarantine_dir(self) -> Path:
        return self.data_dir / "quarantine"


@lru_cache
def get_settings() -> Settings:
    return Settings()
