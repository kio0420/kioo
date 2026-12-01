"""Typed models for the Taipei bus open-data feeds.

Field names are snake_case; ``alias`` maps them to the raw feed keys. Most raw values are
strings, so the validators here coerce them. Unknown enum codes never fail a record: they
become ``None`` and are logged once per (enum, value).

Note the two meanings of ``RouteID`` (see docs/DESIGN.md §2):
- BusData / BusEvent ``RouteID`` is the *sub route* id (``Route.pathAttributeId``)
  -> ``sub_route_id``.
- EstimateTime ``RouteID`` and ``Stop.routeId`` are the *main route* id (``Route.Id``)
  -> ``route_id``.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from datetime import datetime
from enum import IntEnum, StrEnum
from typing import Annotated, Any
from zoneinfo import ZoneInfo

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, model_validator

log = logging.getLogger(__name__)

TAIPEI = ZoneInfo("Asia/Taipei")
UPDATE_TIME_FORMAT = "%Y/%m/%d %H:%M:%S"
DATA_TIME_FORMAT = "%Y-%m-%d %H:%M:%S"


# ---------------------------------------------------------------- enums


class City(StrEnum):
    """Which city's feed a record came from.

    Decided only by the URL a file was downloaded from: both cities' files say
    ``EssentialInfo.Location.name = "台北市"``, so never infer the city from content.
    """

    TPE = "TPE"
    NTPC = "NTPC"

    @property
    def name_zh(self) -> str:
        return CITY_NAMES_ZH[self]

    @property
    def feed_path(self) -> str:
        """Path segment under https://tcgbusfs.blob.core.windows.net/."""
        return CITY_FEED_PATHS[self]


CITY_NAMES_ZH: dict[City, str] = {City.TPE: "臺北市", City.NTPC: "新北市"}
CITY_FEED_PATHS: dict[City, str] = {City.TPE: "blobbus", City.NTPC: "ntpcbus"}
ALL_CITIES: tuple[City, ...] = (City.TPE, City.NTPC)


def parse_city(value: str | City) -> City:
    """Accept ``TPE`` / ``ntpc`` / ``臺北市`` / ``新北`` and friends."""
    if isinstance(value, City):
        return value
    v = value.strip()
    try:
        return City(v.upper())
    except ValueError:
        pass
    v = v.replace("台", "臺").removesuffix("市")
    for city, name in CITY_NAMES_ZH.items():
        if v == name.removesuffix("市"):
            return city
    raise ValueError(f"unknown city {value!r}; use one of {', '.join(c.value for c in City)}")


class FeedName(StrEnum):
    BUS_DATA = "GetBusData"
    BUS_EVENT = "GetBusEvent"
    ESTIMATE_TIME = "GetEstimateTime"
    ROUTE = "GetRoute"
    STOP = "GetStop"
    PATH_DETAIL = "GetPathDetail"


class GoBack(IntEnum):
    """GoBack in BusData / BusEvent / Stop."""

    GO = 0
    BACK = 1
    UNKNOWN = 2


class EtaGoBack(IntEnum):
    """GoBack in EstimateTime (different code table!)."""

    GO = 0
    BACK = 1
    NOT_DEPARTED = 2
    LAST_PASSED = 3


class DutyStatus(IntEnum):
    NORMAL = 0
    START = 1
    END = 2


class BusStatus(IntEnum):
    NORMAL = 0
    ACCIDENT = 1
    BREAKDOWN = 2
    TRAFFIC_JAM = 3
    EMERGENCY = 4
    REFUELING = 5
    NOT_IN_SERVICE = 99


class CarType(IntEnum):
    NORMAL = 0
    LOW_FLOOR = 1
    ACCESSIBLE = 2
    DOG_FRIENDLY = 3


class CarOnStop(IntEnum):
    DEPART = 0
    ARRIVE = 1


class EtaCode(IntEnum):
    OK = 0
    NOT_DEPARTED = -1
    NO_STOP = -2
    LAST_PASSED = -3
    NOT_OPERATING = -4


class Pgp(IntEnum):
    ALIGHT_ONLY = -1
    BOTH = 0
    BOARD_ONLY = 1


ETA_CODE_TEXT: dict[EtaCode, str] = {
    EtaCode.NOT_DEPARTED: "尚未發車",
    EtaCode.NO_STOP: "交管不停靠",
    EtaCode.LAST_PASSED: "末班車已過",
    EtaCode.NOT_OPERATING: "今日未營運",
}


# ---------------------------------------------------------------- coercion helpers

_warned_unknown: set[tuple[str, str]] = set()


def _blank_to_none(v: Any) -> Any:
    if isinstance(v, str):
        v = v.strip()
        return v or None
    return v


def _enum_validator(enum_cls: type[IntEnum]) -> BeforeValidator:
    def coerce(v: Any) -> IntEnum | None:
        v = _blank_to_none(v)
        if v is None:
            return None
        try:
            return enum_cls(int(v))
        except (ValueError, TypeError):
            key = (enum_cls.__name__, str(v))
            if key not in _warned_unknown:
                _warned_unknown.add(key)
                log.warning("unknown %s code %r; stored as null", enum_cls.__name__, v)
            return None

    return BeforeValidator(coerce)


def parse_taipei_time(value: str, fmt: str) -> datetime:
    """Parse a naive Taipei wall-clock string into an aware datetime."""
    return datetime.strptime(value.strip(), fmt).replace(tzinfo=TAIPEI)


def _data_time(v: Any) -> Any:
    if isinstance(v, str):
        return parse_taipei_time(v, DATA_TIME_FORMAT)
    if isinstance(v, datetime) and v.tzinfo is None:
        return v.replace(tzinfo=TAIPEI)
    return v


def parse_headway_minutes(value: Any) -> int | None:
    """Parse a headway field into minutes.

    The feed uses ``mm`` (e.g. ``"10"``) or a 4-digit ``mmMM`` *range* such as ``"0715"``
    meaning 7–15 minutes; for a range the rounded midpoint is returned. Values outside
    1–240 minutes, blanks and anything unparsable return ``None``.
    """
    if value is None:
        return None
    s = str(value).strip()
    if not s.isdigit():
        return None
    if len(s) == 4:
        lo, hi = int(s[:2]), int(s[2:])
        if lo > hi:
            lo, hi = hi, lo
        minutes = round((lo + hi) / 2)
    elif len(s) <= 3:
        minutes = int(s)
    else:
        return None
    return minutes if 1 <= minutes <= 240 else None


def _azimuth(v: Any) -> Any:
    """Azimuth in degrees; the feed uses 65535 (and other out-of-range values) for unknown."""
    v = _blank_to_none(v)
    if v is None:
        return None
    a = int(float(v))
    return a if 0 <= a <= 360 else None


OptInt = Annotated[int | None, BeforeValidator(_blank_to_none)]
OptFloat = Annotated[float | None, BeforeValidator(_blank_to_none)]
OptStr = Annotated[str | None, BeforeValidator(_blank_to_none)]
TaipeiDateTime = Annotated[datetime, BeforeValidator(_data_time)]
Azimuth = Annotated[int | None, BeforeValidator(_azimuth)]
HeadwayMinutes = Annotated[int | None, BeforeValidator(parse_headway_minutes)]

GoBackField = Annotated[GoBack | None, _enum_validator(GoBack)]
EtaGoBackField = Annotated[EtaGoBack | None, _enum_validator(EtaGoBack)]
DutyStatusField = Annotated[DutyStatus | None, _enum_validator(DutyStatus)]
BusStatusField = Annotated[BusStatus | None, _enum_validator(BusStatus)]
CarTypeField = Annotated[CarType | None, _enum_validator(CarType)]
CarOnStopField = Annotated[CarOnStop | None, _enum_validator(CarOnStop)]
PgpField = Annotated[Pgp | None, _enum_validator(Pgp)]


# ---------------------------------------------------------------- record models


class _FeedModel(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="ignore", frozen=True)


class BusPosition(_FeedModel):
    car_id: int = Field(alias="CarID")
    bus_id: str = Field(alias="BusID")
    provider_id: OptInt = Field(default=None, alias="ProviderID")
    station_id: OptInt = Field(default=None, alias="StationID")
    sub_route_id: int = Field(alias="RouteID")  # = Route.pathAttributeId
    go_back: GoBackField = Field(default=None, alias="GoBack")
    duty_status: DutyStatusField = Field(default=None, alias="DutyStatus")
    bus_status: BusStatusField = Field(default=None, alias="BusStatus")
    car_type: CarTypeField = Field(default=None, alias="CarType")
    lon: float = Field(alias="Longitude")
    lat: float = Field(alias="Latitude")
    speed_kmh: OptFloat = Field(default=None, alias="Speed")
    azimuth: Azimuth = Field(default=None, alias="Azimuth")
    data_time: TaipeiDateTime = Field(alias="DataTime")


class BusEvent(_FeedModel):
    car_id: int = Field(alias="CarID")
    bus_id: str = Field(alias="BusID")
    provider_id: OptInt = Field(default=None, alias="ProviderID")
    station_id: OptInt = Field(default=None, alias="StationID")
    sub_route_id: int = Field(alias="RouteID")  # = Route.pathAttributeId
    go_back: GoBackField = Field(default=None, alias="GoBack")
    duty_status: DutyStatusField = Field(default=None, alias="DutyStatus")
    bus_status: BusStatusField = Field(default=None, alias="BusStatus")
    car_type: CarTypeField = Field(default=None, alias="CarType")
    stop_id: int = Field(alias="StopID")
    car_on_stop: CarOnStopField = Field(default=None, alias="CarOnStop")
    data_time: TaipeiDateTime = Field(alias="DataTime")


class EtaRecord(_FeedModel):
    route_id: int = Field(alias="RouteID")  # = Route.Id (main route)
    stop_id: int = Field(alias="StopID")
    go_back: EtaGoBackField = Field(default=None, alias="GoBack")
    eta_seconds: int | None = None
    eta_code: EtaCode | None = EtaCode.OK

    @model_validator(mode="before")
    @classmethod
    def _split_estimate(cls, data: Any) -> Any:
        if not isinstance(data, dict) or "EstimateTime" not in data:
            return data
        data = dict(data)
        raw = _blank_to_none(data.pop("EstimateTime"))
        if raw is None:
            data["eta_seconds"], data["eta_code"] = None, None
            return data
        value = int(raw)
        if value >= 0:
            data["eta_seconds"], data["eta_code"] = value, EtaCode.OK
        else:
            data["eta_seconds"] = None
            try:
                data["eta_code"] = EtaCode(value)
            except ValueError:
                key = ("EtaCode", str(value))
                if key not in _warned_unknown:
                    _warned_unknown.add(key)
                    log.warning("unknown EstimateTime code %r; stored as null", value)
                data["eta_code"] = None
        return data


class RouteInfo(_FeedModel):
    id: int = Field(alias="Id")
    path_attribute_id: int = Field(alias="pathAttributeId")
    path_attribute_name: OptStr = Field(default=None, alias="pathAttributeName")
    name_zh: str = Field(alias="nameZh")
    name_en: OptStr = Field(default=None, alias="nameEn")
    provider_id: OptInt = Field(default=None, alias="providerId")
    provider_name: OptStr = Field(default=None, alias="providerName")
    departure_zh: OptStr = Field(default=None, alias="departureZh")
    destination_zh: OptStr = Field(default=None, alias="destinationZh")
    go_first_bus_time: OptStr = Field(default=None, alias="goFirstBusTime")
    go_last_bus_time: OptStr = Field(default=None, alias="goLastBusTime")
    back_first_bus_time: OptStr = Field(default=None, alias="backFirstBusTime")
    back_last_bus_time: OptStr = Field(default=None, alias="backLastBusTime")
    peak_headway: HeadwayMinutes = Field(default=None, alias="peakHeadway")
    off_peak_headway: HeadwayMinutes = Field(default=None, alias="offPeakHeadway")
    distance_km: OptFloat = Field(default=None, alias="distance")
    route_type: OptInt = Field(default=None, alias="routeType")


class StopInfo(_FeedModel):
    id: int = Field(alias="Id")
    route_id: int = Field(alias="routeId")  # = Route.Id (main route)
    go_back: GoBackField = Field(default=None, alias="goBack")
    seq_no: int = Field(alias="seqNo")
    name_zh: str = Field(alias="nameZh")
    name_en: OptStr = Field(default=None, alias="nameEn")
    lon: float = Field(alias="longitude")
    lat: float = Field(alias="latitude")
    stop_location_id: OptInt = Field(default=None, alias="stopLocationId")
    pgp: PgpField = Field(default=None, alias="pgp")
    address: OptStr = Field(default=None, alias="address")


class PathDetail(_FeedModel):
    """GetPathDetail: the stop sequence of each sub route (not collected yet)."""

    id: int = Field(alias="id")
    path_attribute_id: int = Field(alias="pathAttributeId")  # = sub_route_id
    stop_id: int = Field(alias="stopId")
    sequence_no: int = Field(alias="sequenceNo")
    type: OptInt = Field(default=None, alias="type")
    type_attribute: OptStr = Field(default=None, alias="typeAttribute")


FEED_MODELS: dict[FeedName, type[_FeedModel]] = {
    FeedName.BUS_DATA: BusPosition,
    FeedName.BUS_EVENT: BusEvent,
    FeedName.ESTIMATE_TIME: EtaRecord,
    FeedName.ROUTE: RouteInfo,
    FeedName.STOP: StopInfo,
    FeedName.PATH_DETAIL: PathDetail,
}

DYNAMIC_FEEDS: tuple[FeedName, ...] = (
    FeedName.BUS_DATA,
    FeedName.BUS_EVENT,
    FeedName.ESTIMATE_TIME,
)


@dataclass(frozen=True)
class FeedSnapshot[T: BaseModel]:
    city: City
    feed: FeedName
    update_time: datetime  # Asia/Taipei aware
    fetched_at: datetime  # UTC aware
    records: list[T] = field(default_factory=list)
    invalid_count: int = 0
