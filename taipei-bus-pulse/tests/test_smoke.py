from __future__ import annotations

import pytest
from pydantic import ValidationError
from typer.testing import CliRunner

from tbp import __version__
from tbp.cli import app
from tbp.config import Settings


def test_version() -> None:
    assert __version__


def test_cli_lists_six_commands() -> None:
    result = CliRunner().invoke(app, ["--help"])
    assert result.exit_code == 0
    for cmd in ("collect", "sync-static", "compact", "derive", "report", "serve"):
        assert cmd in result.output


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
