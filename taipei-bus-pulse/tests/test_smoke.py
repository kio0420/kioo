from __future__ import annotations

import re

import pytest
from pydantic import ValidationError
from typer.testing import CliRunner

from tbp import __version__
from tbp.cli import app
from tbp.config import Settings
from tbp.feeds.models import City

ANSI = re.compile(r"\x1b\[[0-9;]*m")


def plain(text: str) -> str:
    """Help output without ANSI styling (rich forces colour on GitHub Actions)."""
    return ANSI.sub("", text)


def test_version() -> None:
    assert __version__


def test_cli_lists_commands() -> None:
    result = CliRunner().invoke(app, ["--help"])
    assert result.exit_code == 0
    for cmd in ("collect", "sync-static", "compact", "derive", "report", "serve", "query"):
        assert cmd in plain(result.output)


@pytest.mark.parametrize(
    "cmd", ["collect", "sync-static", "compact", "derive", "report", "serve", "query"]
)
def test_every_command_has_city_option(cmd: str) -> None:
    result = CliRunner().invoke(app, [cmd, "--help"], env={"COLUMNS": "200"})
    assert result.exit_code == 0 and "--city" in plain(result.output)


def test_poll_interval_below_15_is_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("TBP_POLL_INTERVAL_S", "10")
    with pytest.raises(ValidationError):
        Settings()


def test_settings_from_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("TBP_POLL_INTERVAL_S", "30")
    monkeypatch.setenv("TBP_BASE_URL", "https://example.test/x")
    s = Settings()
    assert s.poll_interval_s == 30
    assert s.base_url == "https://example.test/x/"
    assert s.url_for(City.TPE) == "https://example.test/x/"  # base_url = TPE alias
    assert s.url_for(City.NTPC) == "https://tcgbusfs.blob.core.windows.net/ntpcbus/"


def test_default_cities_and_urls() -> None:
    s = Settings()
    assert s.cities == [City.TPE, City.NTPC]
    assert s.url_for(City.TPE).endswith("/blobbus/")


@pytest.mark.parametrize(
    ("env", "expected"),
    [
        ("TPE,NTPC", [City.TPE, City.NTPC]),
        ("NTPC", [City.NTPC]),
        ("ntpc, tpe", [City.NTPC, City.TPE]),
    ],
)
def test_cities_env(monkeypatch: pytest.MonkeyPatch, env: str, expected: list[City]) -> None:
    monkeypatch.setenv("TBP_CITIES", env)
    assert Settings().cities == expected


def test_city_base_urls_override() -> None:
    s = Settings(city_base_urls={City.NTPC: "https://mirror.test/n"})
    assert s.url_for(City.NTPC) == "https://mirror.test/n/"
