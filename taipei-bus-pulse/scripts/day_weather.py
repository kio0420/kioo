"""Hourly weather of a sampled day, kept beside its summary in the daily archive.

    from day_weather import fetch_day
    weather = fetch_day(date(2026, 12, 20))   # -> the content of <date>/weather.json

scripts/daily_archive.py calls this for every day of the archive that has no
``weather.json`` yet (so the days already kept are filled in too, and a day whose download
failed is tried again the next day). The data is Open-Meteo's historical forecast API
(https://open-meteo.com/en/docs/historical-forecast-api, no key, CC BY 4.0): the hourly
values of the weather model run closest to each hour, for one point per city. It is a
model, not a rain gauge, so it says "it rained in Taipei that morning", not how much fell
at one stop.

``weather.json`` holds, per city, the 24 hourly rows (Asia/Taipei) and a summary per
sampling window. Open-Meteo's precipitation at hour h is the sum of the hour before it, so a
window's rain is the hours that end inside it (07:00-09:30 -> 08, 09 and 10 o'clock, the last
covering half an hour past the window); its temperature is the mean of the hours inside it.
"""

from __future__ import annotations

import json
import time
import urllib.parse
import urllib.request
from collections.abc import Callable
from datetime import date
from typing import Any

SCHEMA_VERSION = 1
API = "https://historical-forecast-api.open-meteo.com/v1/forecast"
SOURCE = "Open-Meteo 歷史預報（historical forecast API，CC BY 4.0），每市一個點"
# One point per city (the city keys of the lake): the main station of each.
POINTS = {
    "TPE": ("臺北車站", 25.0478, 121.5170),
    "NTPC": ("板橋車站", 25.0143, 121.4635),
}
HOURLY = ("temperature_2m", "precipitation", "weather_code", "wind_speed_10m")
COLUMNS = ["hour", "temp_c", "rain_mm", "code", "wind_kmh"]
# Hours whose rain (sum of the hour before) and whose temperature count for each window.
RAIN_HOURS = {"am": (8, 9, 10), "noon": (13,), "pm": (18, 19, 20)}
TEMP_HOURS = {"am": (7, 8, 9), "noon": (12, 13), "pm": (17, 18, 19)}
WET_MM = 0.1  # an hour with at least this much counts as a rainy hour
TIMEOUT_S = 30
TRIES = 2  # a download that fails is tried once more after RETRY_S
RETRY_S = 5

Get = Callable[[str], Any]


def url(lat: float, lon: float, day: date) -> str:
    q = {
        "latitude": f"{lat:.4f}",
        "longitude": f"{lon:.4f}",
        "start_date": day.isoformat(),
        "end_date": day.isoformat(),
        "hourly": ",".join(HOURLY),
        "timezone": "Asia/Taipei",
        "wind_speed_unit": "kmh",
    }
    return f"{API}?{urllib.parse.urlencode(q)}"


def _get(address: str) -> Any:
    req = urllib.request.Request(address, headers={"User-Agent": "taipei-bus-pulse-daily/1.0"})
    for attempt in range(TRIES):
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT_S) as r:  # noqa: S310 - fixed host
                return json.load(r)
        except OSError:
            if attempt == TRIES - 1:
                raise
            time.sleep(RETRY_S)
    raise AssertionError("unreachable")


def _num(v: Any) -> float | None:
    return float(v) if isinstance(v, int | float) and not isinstance(v, bool) else None


def hourly_rows(payload: dict[str, Any], day: date) -> list[list[Any]]:
    """The 24 rows [hour, temp_c, rain_mm, code, wind_kmh] of `day` from an Open-Meteo answer.
    Raises ValueError when the answer is not for that day or lacks an hour."""
    h = payload.get("hourly")
    if not isinstance(h, dict):
        raise ValueError("no hourly data in the answer")
    times = h.get("time") or []
    rows: dict[int, list[Any]] = {}
    for i, t in enumerate(times):
        if not isinstance(t, str) or t[:10] != day.isoformat():
            continue
        hour = int(t[11:13])

        def col(name: str, i: int = i) -> float | None:
            values = h.get(name) or []
            return _num(values[i]) if i < len(values) else None

        code = col("weather_code")
        rows[hour] = [hour, col("temperature_2m"), col("precipitation"),
                      None if code is None else int(code), col("wind_speed_10m")]  # fmt: skip
    if sorted(rows) != list(range(24)):
        raise ValueError(f"expected 24 hours of {day}, got {len(rows)}")
    if all(r[2] is None for r in rows.values()):
        raise ValueError(f"no precipitation for {day} (not in the model archive yet?)")
    return [rows[k] for k in range(24)]


def periods(rows: list[list[Any]]) -> dict[str, dict[str, Any]]:
    """Per sampling window: rain (mm), rainy hours, mean temperature."""
    by_hour = {r[0]: r for r in rows}
    out: dict[str, dict[str, Any]] = {}
    for p, hours in RAIN_HOURS.items():
        rain = [by_hour[h][2] for h in hours if by_hour[h][2] is not None]
        temps = [by_hour[h][1] for h in TEMP_HOURS[p] if by_hour[h][1] is not None]
        out[p] = {
            "rain_mm": round(sum(rain), 1) if rain else None,
            "wet_hours": sum(1 for v in rain if v >= WET_MM),
            "temp_c": round(sum(temps) / len(temps), 1) if temps else None,
        }
    return out


def fetch_day(day: date, get: Get = _get) -> dict[str, Any]:
    """The weather.json of `day`. Raises on a failed download or an incomplete answer."""
    cities: dict[str, Any] = {}
    for city, (name, lat, lon) in POINTS.items():
        rows = hourly_rows(get(url(lat, lon, day)), day)
        rain = [r[2] for r in rows if r[2] is not None]
        cities[city] = {
            "point": name,
            "lat": lat,
            "lon": lon,
            "rain_mm": round(sum(rain), 1),
            "periods": periods(rows),
            "hourly": rows,
        }
    return {
        "version": SCHEMA_VERSION,
        "date": day.isoformat(),
        "source": SOURCE,
        "columns": COLUMNS,
        "wet_mm": WET_MM,
        "rain_hours": {p: list(h) for p, h in RAIN_HOURS.items()},
        "cities": cities,
    }
