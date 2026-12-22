"""scripts/day_weather.py: an Open-Meteo answer becomes one day's weather.json (no network)."""

from __future__ import annotations

import importlib.util
import sys
from datetime import date
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
DAY = date(2026, 12, 20)


@pytest.fixture
def dw() -> ModuleType:
    sys.path.insert(0, str(SCRIPTS))
    spec = importlib.util.spec_from_file_location("day_weather", SCRIPTS / "day_weather.py")
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def answer(day: date = DAY, rain: list[float | None] | None = None) -> dict[str, Any]:
    rain = rain if rain is not None else [0.0] * 24
    return {
        "timezone": "Asia/Taipei",
        "hourly": {
            "time": [f"{day.isoformat()}T{h:02d}:00" for h in range(24)],
            "temperature_2m": [15.0 + h / 2 for h in range(24)],
            "precipitation": rain,
            "weather_code": [61 if (r or 0) > 0 else 3 for r in rain],
            "wind_speed_10m": [8.0] * 24,
        },
    }


def test_url(dw: ModuleType) -> None:
    u = dw.url(25.0478, 121.517, DAY)
    assert u.startswith("https://historical-forecast-api.open-meteo.com/v1/forecast?")
    assert "start_date=2026-12-20" in u and "end_date=2026-12-20" in u
    assert "timezone=Asia%2FTaipei" in u and "precipitation" in u


def test_periods_use_the_hours_ending_in_the_window(dw: ModuleType) -> None:
    rain = [0.0] * 24
    rain[7] = 5.0  # 06:00-07:00, before the morning window
    rain[8], rain[10] = 1.2, 0.05  # 07:00-08:00 and 09:00-10:00
    rain[13] = 0.4
    rows = dw.hourly_rows(answer(rain=rain), DAY)
    p = dw.periods(rows)
    assert p["am"] == {"rain_mm": 1.2, "wet_hours": 1, "temp_c": 19.0}
    assert p["noon"] == {"rain_mm": 0.4, "wet_hours": 1, "temp_c": 21.2}
    assert p["pm"]["rain_mm"] == 0.0 and p["pm"]["wet_hours"] == 0


def test_fetch_day(dw: ModuleType) -> None:
    asked: list[str] = []

    def get(address: str) -> dict[str, Any]:
        asked.append(address)
        return answer(rain=[0.5] * 24)

    w = dw.fetch_day(DAY, get)
    assert len(asked) == 2 and w["date"] == "2026-12-20"
    assert set(w["cities"]) == {"TPE", "NTPC"}
    tpe = w["cities"]["TPE"]
    assert tpe["point"] == "臺北車站" and tpe["rain_mm"] == 12.0
    assert len(tpe["hourly"]) == 24 and tpe["hourly"][8] == [8, 19.0, 0.5, 61, 8.0]
    assert w["columns"] == ["hour", "temp_c", "rain_mm", "code", "wind_kmh"]


@pytest.mark.parametrize(
    "bad",
    [
        {},
        answer(day=date(2026, 12, 19)),  # another day
        answer(rain=[None] * 24),  # not in the model archive yet
        {"hourly": {**answer()["hourly"], "time": answer()["hourly"]["time"][:20]}},
    ],
)
def test_incomplete_answers_fail(dw: ModuleType, bad: dict[str, Any]) -> None:
    with pytest.raises(ValueError):
        dw.hourly_rows(bad, DAY)
